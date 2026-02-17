async function handleRefreshToken(arg1, arg2, arg3, arg4, arg5) {
    let shopId, partnerId, partnerKey, refreshToken, environment, mainAccountId, merchantId;

    // 인자 파싱 (객체 vs 개별 인자)
    if (typeof arg1 === 'object' && arg1 !== null && arg1.action !== 'refreshToken') {
        ({ shopId, partnerId, partnerKey, refreshToken, environment, mainAccountId, merchantId } = arg1);
    } else if (typeof arg1 === 'object' && arg1.action === 'refreshToken') {
        // 메시지 리스너에서 호출된 경우
        ({ shopId, partnerId, partnerKey, refreshToken, environment, mainAccountId, merchantId } = arg1);
    } else {
        shopId = arg1;
        partnerId = arg2;
        partnerKey = arg3;
        refreshToken = arg4;
        environment = arg5;
    }

    // 필수 파라미터 검증 및 기본값 설정
    partnerId = partnerId || DEFAULT_PARTNER_ID;
    partnerKey = partnerKey || DEFAULT_PARTNER_KEY;
    
    if (!refreshToken) {
        console.error('❌ handleRefreshToken: Missing refreshToken', { shopId, partnerId });
        return { success: false, error: 'refreshToken이 누락되었습니다.' };
    }

    // Lock Key 생성 (Main Account ID가 있으면 그것을 우선 사용)
    const lockKey = mainAccountId ? `main_${mainAccountId}` : `shop_${shopId}`;

    // 이미 진행 중인 갱신 요청이 있으면 해당 Promise 반환 (동시성 제어)
    if (refreshPromises.has(lockKey)) {
        console.log(`⏳ [Token Refresh] Waiting for existing request for ${lockKey}...`);
        return await refreshPromises.get(lockKey);
    }

    // 갱신 로직 실행
    const refreshTask = (async () => {
        try {
            // ✅ dk 프로그램 방식: 클라우드 동기화 제거 - 전달받은 refreshToken만 사용
            // 클라우드 동기화는 별도로 동기화 버튼에서만 실행됨
            console.log(`🔄 [Token Refresh] Starting refresh for ${lockKey}...`);

            // 환경별 토큰 갱신 URL 설정 (v2.auth.access_token/get 사용 - Shopee API 문서 기준)
            let refreshHost, refreshPath;
            if (environment === 'test') {
                refreshHost = 'https://partner.test-stable.shopeemobile.com';
                refreshPath = '/api/v2/auth/access_token/get';
            } else {
                refreshHost = 'https://partner.shopeemobile.com';
                refreshPath = '/api/v2/auth/access_token/get';
            }

            // 서명 생성 (v2.public API는 partner_id + path + timestamp 순서)
            const timestamp = Math.floor(Date.now() / 1000);
            const partnerIdStr = String(partnerId);
            const timestampStr = String(timestamp);
            const signBaseString = `${partnerIdStr}${refreshPath}${timestampStr}`;

            const sign = await generateHMAC(signBaseString, partnerKey);

            // 요청 본문 구성 (v2.auth.access_token/get API 형식)
            const body = {
                refresh_token: refreshToken,
                partner_id: parseInt(partnerId)
            };

            // shop_id가 있으면 항상 shop_id를 우선 사용, 없으면 merchant_id 사용
            if (shopId) {
                body.shop_id = parseInt(shopId);
            } else if (merchantId) {
                body.merchant_id = parseInt(merchantId);
            } else if (mainAccountId) {
                // Fallback: mainAccountId를 merchant_id로 사용 (일부 레거시 호환)
                body.merchant_id = parseInt(mainAccountId);
            } else {
                throw new Error('shop_id 또는 merchant_id가 필요합니다.');
            }

            // API 호출
            const url = `${refreshHost}${refreshPath}?partner_id=${partnerId}&timestamp=${timestamp}&sign=${sign}`;

            console.log('🔄 [Token Refresh] Request (v2.auth.access_token/get):', { url: url.replace(sign, '***'), body });

            let response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });

            let data = await response.json();
            console.log("🔄 [Token Refresh] Response (Attempt 1):", JSON.stringify(data, null, 2));

            // 1차 시도 실패 시 Fallback: Merchant ID로 실패했다면 Shop ID로 재시도
            if (data.error && (body.merchant_id) && shopId) {
                const errorMsg = data.message || data.error || '';
                // "wrong" (토큰/ID 불일치) 또는 "required" (파라미터 오류) 관련 에러 시 재시도
                if (errorMsg.includes('wrong') || errorMsg.includes('required') || data.error === 'error_param') {
                    console.warn('⚠️ [Token Refresh] Merchant ID refresh failed. Retrying with Shop ID...', errorMsg);

                    const newBody = {
                        refresh_token: refreshToken,
                        partner_id: parseInt(partnerId),
                        shop_id: parseInt(shopId)
                    };

                    console.log('🔄 [Token Refresh] Request (Attempt 2 - Fallback):', { url: url.replace(sign, '***'), body: newBody });

                    response = await fetch(url, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(newBody)
                    });

                    data = await response.json();
                    console.log("🔄 [Token Refresh] Response (Attempt 2):", JSON.stringify(data, null, 2));
                }
            }

            // v2.auth.access_token/get 응답 처리
            // 응답에는 access_token, refresh_token (또는 new_refresh_token), expire_in이 포함됨
            if (data.access_token && !data.error) {
                // new_refresh_token이 있으면 우선 사용, 없으면 refresh_token 사용
                const newRefreshToken = data.new_refresh_token || data.refresh_token;
                
                if (!newRefreshToken) {
                    console.warn('⚠️ [Token Refresh] No new refresh_token in response. Using existing one.');
                }

                // 성공! 스토리지 업데이트
                const result = await chrome.storage.local.get(['connectedShops']);
                const shops = result.connectedShops || [];
                let updatedCount = 0;

                // ✅ dk 프로그램 방식: refresh_token은 shop_id에 종속되므로, 요청한 샵만 갱신
                // ⚠️ 핵심: refresh_token은 shop_id별로 독립적이며, 각 샵의 refresh_token으로만 해당 샵 갱신 가능
                if (mainAccountId) {
                    // 같은 main_account_id를 가진 모든 샵 찾기 (참고용)
                    const shopsInGroup = shops.filter(s => s.main_account_id === mainAccountId.toString());
                    console.log(`🔄 [Token Refresh] Main Account 그룹 발견: ${shopsInGroup.length}개 샵 (main_account_id: ${mainAccountId})`);
                    console.log(`⚠️ [Token Refresh] refresh_token은 shop_id에 종속됨 - 요청한 샵(${shopId})만 갱신`);
                    
                    // ✅ 요청한 샵의 토큰만 저장 (dk 프로그램 방식)
                    const requestedShop = shopsInGroup.find(s => s.shop_id?.toString() === shopId?.toString());
                    if (requestedShop) {
                        const expiresInSeconds = data.expire_in || data.expires_in || 3600;
                        const expireDateTime = new Date(Date.now() + expiresInSeconds * 1000).toISOString();
                        const refreshExpireDateTime = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
                        
                        Object.assign(requestedShop, {
                            access_token: data.access_token, // ✅ 요청한 샵의 고유 access_token
                            refresh_token: newRefreshToken || refreshToken, // ✅ 해당 샵의 refresh_token (새로 받은 것 또는 기존 것)
                            expires_in: expiresInSeconds,
                            expire_date_time: expireDateTime,
                            refresh_expire_date_time: refreshExpireDateTime,
                            last_refreshed: new Date().toISOString()
                        });
                        
                        if (data.merchant_id_list && data.merchant_id_list.length > 0) {
                            requestedShop.merchant_id = data.merchant_id_list[0].toString();
                        } else if (data.merchant_id) {
                            requestedShop.merchant_id = data.merchant_id.toString();
                        }
                        
                        updatedCount++;
                        console.log(`✅ [Token Refresh] 샵 ${requestedShop.shop_id} 토큰 갱신 완료`);
                        console.log(`   - access_token: ${data.access_token?.substring(0, 20)}...`);
                        console.log(`   - refresh_token: ${(newRefreshToken || refreshToken)?.substring(0, 20)}...`);
                    } else {
                        console.warn(`⚠️ [Token Refresh] 요청한 샵(${shopId})을 그룹에서 찾을 수 없음`);
                    }
                    
                    // ⚠️ 다른 샵들은 갱신하지 않음 - 각 샵은 자신의 refresh_token으로 개별 갱신 필요
                    console.log(`ℹ️ [Token Refresh] 다른 샵들은 API 호출 실패 시 자동으로 개별 갱신됨`);
                }
                // 단일 샵인 경우 해당 샵만 업데이트
                else if (shopId) {
                    const shopIndex = shops.findIndex(s => s.shop_id === shopId.toString());
                    if (shopIndex >= 0) {
                        // 업데이트할 데이터 준비
                        const expiresInSeconds = data.expire_in || data.expires_in || 3600;
                        const expireDateTime = new Date(Date.now() + expiresInSeconds * 1000).toISOString();
                        const refreshExpireDateTime = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
                        
                        const updateData = {
                            access_token: data.access_token,
                            refresh_token: newRefreshToken || refreshToken,
                            expires_in: expiresInSeconds,
                            expire_date_time: expireDateTime,
                            refresh_expire_date_time: refreshExpireDateTime,
                            last_refreshed: new Date().toISOString()
                        };

                        if (data.merchant_id_list && data.merchant_id_list.length > 0) {
                            updateData.merchant_id = data.merchant_id_list[0].toString();
                        } else if (data.merchant_id) {
                            updateData.merchant_id = data.merchant_id.toString();
                        }
                        
                        Object.assign(shops[shopIndex], updateData);
                        updatedCount++;
                    }
                }

                if (updatedCount > 0) {
                    await chrome.storage.local.set({ connectedShops: shops });
                    console.log(`✅ [Token Refresh] Updated tokens for ${updatedCount} shops. New refresh_token: ${newRefreshToken ? 'Yes' : 'No'}`);
                    
                    // ===== 머천트 토큰 갱신 =====
                    // 샵에 merchant_id가 있으면 머천트 토큰도 별도로 갱신
                    const shopsWithMerchant = shops.filter(s => s.merchant_id && s.access_token);
                    const merchantIds = [...new Set(shopsWithMerchant.map(s => s.merchant_id))];
                    
                    for (const mid of merchantIds) {
                        try {
                            const merchantShop = shopsWithMerchant.find(s => s.merchant_id === mid);
                            if (!merchantShop) continue;
                            
                            // ✅ 중요: Merchant 토큰 갱신에는 merchant_refresh_token 사용
                            // merchant_refresh_token이 없으면 refresh_token 사용 (fallback)
                            const merchantRefreshToken = merchantShop.merchant_refresh_token || merchantShop.refresh_token;
                            
                            if (!merchantRefreshToken) {
                                console.warn(`⚠️ [Token Refresh] Merchant refresh token not found for merchant_id: ${mid}. Skipping...`);
                                continue;
                            }
                            
                            console.log(`🔄 [Token Refresh] Refreshing merchant token for merchant_id: ${mid}`);
                            console.log(`   Using refresh_token: ${merchantShop.merchant_refresh_token ? 'merchant_refresh_token' : 'refresh_token (fallback)'}`);
                            
                            // 머천트 토큰 갱신 API 호출
                            const mTimestamp = Math.floor(Date.now() / 1000);
                            const mSignBaseString = `${partnerId}${refreshPath}${mTimestamp}`;
                            const mSign = await generateHMAC(mSignBaseString, partnerKey);
                            const mUrl = `${refreshHost}${refreshPath}?partner_id=${partnerId}&timestamp=${mTimestamp}&sign=${mSign}`;
                            
                            const mBody = {
                                refresh_token: merchantRefreshToken, // ✅ merchant_refresh_token 우선 사용
                                partner_id: parseInt(partnerId),
                                merchant_id: parseInt(mid) // ✅ merchant_id 필수
                            };
                            
                            console.log(`🔄 [Token Refresh] Merchant API Request:`, { 
                                url: mUrl.replace(mSign, '***'), 
                                body: { ...mBody, refresh_token: '***' } 
                            });
                            
                            const mResponse = await fetch(mUrl, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify(mBody)
                            });
                            
                            const mData = await mResponse.json();
                            console.log(`🔄 [Token Refresh] Merchant API Response for ${mid}:`, JSON.stringify(mData, null, 2));
                            
                            if (mData.access_token && !mData.error) {
                                // ✅ KRSC: Merchant 토큰 expire_date_time 계산 및 저장
                                const merchantExpiresInSeconds = mData.expire_in || mData.expires_in || 3600;
                                const merchantExpireDateTime = new Date(Date.now() + merchantExpiresInSeconds * 1000).toISOString();
                                const merchantRefreshExpireDateTime = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(); // 30일 후
                                
                                // 해당 머천트의 모든 샵에 merchant_access_token 저장
                                shops.forEach(s => {
                                    if (s.merchant_id === mid) {
                                        s.merchant_access_token = mData.access_token;
                                        s.merchant_refresh_token = mData.new_refresh_token || mData.refresh_token;
                                        s.merchant_expire_date_time = merchantExpireDateTime; // ✅ 추가: Merchant 토큰 만료 시간
                                        s.merchant_refresh_expire_date_time = merchantRefreshExpireDateTime; // ✅ 추가
                                    }
                                });
                                console.log(`✅ [Token Refresh] Merchant token refreshed for merchant_id: ${mid}`);
                            } else {
                                const errorMsg = mData.error || mData.message || 'Unknown error';
                                const errorDetail = mData.error_description || mData.msg || '';
                                console.error(`❌ [Token Refresh] Merchant token refresh failed for ${mid}:`, errorMsg, errorDetail);
                                console.error(`   Request body:`, { 
                                    merchant_id: parseInt(mid),
                                    partner_id: parseInt(partnerId),
                                    refresh_token: merchantRefreshToken ? '***' : 'MISSING'
                                });
                                
                                // error_param 에러인 경우 상세 정보 출력
                                if (errorMsg === 'error_param' || errorMsg.includes('param')) {
                                    console.error(`   ⚠️ Parameter error - Possible causes:`);
                                    console.error(`   1. merchant_id (${mid}) is incorrect`);
                                    console.error(`   2. refresh_token is invalid or expired`);
                                    console.error(`   3. refresh_token belongs to different merchant_id`);
                                    console.error(`   4. partner_id (${partnerId}) is incorrect`);
                                }
                            }
                        } catch (mError) {
                            console.error(`❌ [Token Refresh] Merchant token refresh exception for ${mid}:`, mError);
                            console.error(`   Error message:`, mError.message);
                            console.error(`   Stack:`, mError.stack);
                        }
                    }
                    
                    // 머천트 토큰 업데이트 후 다시 저장
                    if (merchantIds.length > 0) {
                        await chrome.storage.local.set({ connectedShops: shops });
                        console.log(`✅ [Token Refresh] Saved merchant tokens for ${merchantIds.length} merchants`);
                    }
                    // ===== 머천트 토큰 갱신 끝 =====
                    
                    // ✅ 즉시 Firebase에 업로드 (다른 브라우저와 동기화)
                    try {
                        // 로컬 shops 배열을 직접 Firebase에 업로드
                        const uploadResult = await uploadShopsToFirebase(shops);
                        if (uploadResult) {
                            console.log('✅ [Token Refresh] Firebase에 토큰 즉시 업로드 완료');
                        } else {
                            console.warn('⚠️ [Token Refresh] Firebase 업로드 실패 (메시지로 재시도)');
                            // Fallback: 메시지로도 시도
                            chrome.runtime.sendMessage({ action: 'syncShopsToCloud' }).catch(() => {});
                        }
                    } catch (uploadError) {
                        console.error('❌ [Token Refresh] Firebase 업로드 에러:', uploadError);
                        // 에러 발생해도 메시지로 재시도
                        chrome.runtime.sendMessage({ action: 'syncShopsToCloud' }).catch(() => {});
                    }
                } else {
                    console.warn('⚠️ [Token Refresh] Token refreshed but no matching shops found in storage to update.');
                }

                console.log('✅ [handleRefreshToken] 완료 - shopId:', shopId, 'merchantId:', merchantId || 'none');
                
                // ✅ return 값 계산 (변수 스코프 문제 해결)
                const returnExpiresInSeconds = data.expire_in || data.expires_in || 3600;
                const returnExpireDateTime = new Date(Date.now() + returnExpiresInSeconds * 1000).toISOString();
                const returnRefreshExpireDateTime = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
                
                // merchant_id 추출
                let returnMerchantId = null;
                if (data.merchant_id_list && data.merchant_id_list.length > 0) {
                    returnMerchantId = data.merchant_id_list[0].toString();
                } else if (data.merchant_id) {
                    returnMerchantId = data.merchant_id.toString();
                }
                
                return {
                    success: true,
                    access_token: data.access_token,
                    refresh_token: newRefreshToken || refreshToken,
                    expires_in: returnExpiresInSeconds,
                    expire_date_time: returnExpireDateTime,
                    refresh_expire_date_time: returnRefreshExpireDateTime,
                    shop_id: data.shop_id,
                    merchant_id: returnMerchantId
                };
            } else {
                // ✅ dk 프로그램 방식: 클라우드 fallback 제거 - 실패하면 그냥 실패 반환
                const errorMsg = data.message || data.error || '토큰 갱신 실패';
                console.error('❌ [Token Refresh] API Error:', errorMsg);
                console.error('❌ [Token Refresh] Full error response:', JSON.stringify(data, null, 2));
                
                return {
                    success: false,
                    error: errorMsg,
                    message: errorMsg,
                    details: data
                };
            }
        } catch (error) {
            console.error('❌ [Token Refresh] Exception:', error);
            return {
                success: false,
                error: error.message
            };
        } finally {
            // 작업 완료 후 Lock 해제
            refreshPromises.delete(lockKey);
        }
    })();

    // Promise 저장
    refreshPromises.set(lockKey, refreshTask);

    return await refreshTask;
}
