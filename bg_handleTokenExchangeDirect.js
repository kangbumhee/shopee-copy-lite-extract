async function handleTokenExchangeDirect(request) {
    try {
        const { code, shopId, mainAccountId, partnerId, partnerKey, environment } = request;

        // 환경별 토큰 교환 URL 설정 (문서에 따른 정확한 도메인)
        let tokenHost, tokenPath;
        if (environment === 'test') {
            // Sandbox 환경: https://partner.test-stable.shopeemobile.com/
            tokenHost = 'https://partner.test-stable.shopeemobile.com';
            tokenPath = '/api/v2/auth/token/get';
        } else {
            // Production 환경: https://partner.shopeemobile.com/ (SG 근처)
            tokenHost = 'https://partner.shopeemobile.com';
            tokenPath = '/api/v2/auth/token/get';
        }

        // 서명 생성: partner_id + api path + timestamp (모든 값을 문자열로 변환)
        const timestamp = Math.floor(Date.now() / 1000);
        const partnerIdStr = String(partnerId);
        const timestampStr = String(timestamp);
        const signBaseString = `${partnerIdStr}${tokenPath}${timestampStr}`;

        console.log('토큰 교환 서명 생성:');
        console.log('  - Partner ID:', partnerIdStr, '(타입:', typeof partnerIdStr, ')');
        console.log('  - Path:', tokenPath);
        console.log('  - Timestamp:', timestampStr, '(타입:', typeof timestampStr, ')');
        console.log('  - Base String:', signBaseString);

        const sign = await generateHMAC(signBaseString, partnerKey);
        console.log('  - 생성된 서명:', sign.substring(0, 20) + '...', '(길이:', sign.length, ')');

        // 요청 본문 구성
        const body = {
            code: code,
            partner_id: parseInt(partnerId)
        };

        if (shopId) {
            body.shop_id = parseInt(shopId);
        } else if (mainAccountId) {
            body.main_account_id = parseInt(mainAccountId);
        }

        // API 호출
        const url = `${tokenHost}${tokenPath}?partner_id=${partnerId}&timestamp=${timestamp}&sign=${sign}`;
        console.log('Token Exchange Request:', {
            url: url.replace(sign, '***'),
            body: { ...body, code: code.substring(0, 10) + '...' }
        });

        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body)
        });

        const data = await response.json();

        console.log('Token Exchange RAW Response:', JSON.stringify(data, null, 2));

        console.log('Token Exchange Response:', {
            success: !!data.access_token,
            error: data.error,
            message: data.message,
            hasShopIdList: !!data.shop_id_list,
            hasMerchantIdList: !!data.merchant_id_list
        });

        if (data.access_token && !data.error) {
            // 샵 레벨 인증
            if (shopId || data.shop_id) {
                const finalShopId = (data.shop_id || shopId).toString();

                const result = await chrome.storage.local.get(['connectedShops']);
                const shops = result.connectedShops || [];

                const existingIndex = shops.findIndex(s => s.shop_id === finalShopId);

                // 이전 메모 복원 (샵 삭제 후 다시 연결한 경우)
                let savedMemo = '';
                try {
                    const memoResult = await chrome.storage.local.get(['shopMemos']);
                    const shopMemos = memoResult.shopMemos || {};
                    if (shopMemos[finalShopId]) {
                        savedMemo = shopMemos[finalShopId];
                        console.log('✅ 이전 메모 복원:', savedMemo);
                    }
                } catch (error) {
                    console.error('메모 복원 오류:', error);
                }

                const shopData = {
                    shop_id: finalShopId,
                    partner_id: partnerId.toString(),
                    partner_key: partnerKey, // ⚠️ 필수! API 서명에 사용
                    access_token: data.access_token,
                    refresh_token: data.refresh_token,
                    expires_in: data.expire_in || data.expires_in || 3600,
                    expire_date_time: new Date(Date.now() + (data.expire_in || data.expires_in || 3600) * 1000).toISOString(),
                    refresh_expire_date_time: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(), // 30일 후
                    environment: environment, // 환경 정보 저장
                    connected_at: new Date().toISOString(),
                    memo: savedMemo // 이전 메모 복원
                };

                // merchant_id 저장 (CBSC 샵 지원)
                if (data.merchant_id_list && data.merchant_id_list.length > 0) {
                    shopData.merchant_id = data.merchant_id_list[0].toString();
                }

                // 샵 정보 가져오기 (이름 등)
                try {
                    const shopInfo = await getShopInfo(finalShopId, partnerId, partnerKey, data.access_token, environment);
                    if (shopInfo && shopInfo.shop_name) {
                        shopData.shop_name = shopInfo.shop_name;
                        shopData.region = shopInfo.region;
                    }
                } catch (error) {
                    console.error('샵 정보 가져오기 실패:', error);
                }

                // Merchant 정보 가져오기 (CBSC 샵인 경우 merchant_name 조회)
                if (shopData.merchant_id) {
                    try {
                        console.log('🏪 [연결] Merchant ID가 있어 merchant_name 조회:', shopData.merchant_id);
                        const merchantInfo = await getMerchantInfo(shopData.merchant_id, partnerId, partnerKey, data.access_token, environment);
                        if (merchantInfo && merchantInfo.merchant_name) {
                            shopData.merchant_name = merchantInfo.merchant_name;
                            shopData.merchant_region = merchantInfo.merchant_region;
                            shopData.is_cbsc = true;
                            console.log('🏪 [연결] Merchant Name 조회 성공:', merchantInfo.merchant_name);
                        }
                    } catch (error) {
                        console.error('Merchant 정보 가져오기 실패:', error);
                    }
                }

                // Merchant 토큰: 초기 연결 시 동일 토큰 사용 (code는 재사용 불가)
                // main_account_id 인증 시 access_token이 Merchant API 권한을 포함하고 있음
                // 이후 갱신 시 merchant_id로 갱신한 토큰을 merchant_access_token으로 저장
                if (shopData.merchant_id) {
                    // 초기 연결 시에는 동일 토큰 사용 (Merchant API 권한 포함)
                    // ✅ KRSC: Merchant 토큰 expire_date_time도 함께 저장
                    const expiresInSeconds = data.expire_in || data.expires_in || 3600;
                    shopData.merchant_access_token = data.access_token;
                    shopData.merchant_refresh_token = data.refresh_token;
                    shopData.merchant_expire_date_time = new Date(Date.now() + expiresInSeconds * 1000).toISOString();
                    shopData.merchant_refresh_expire_date_time = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(); // 30일 후
                    console.log('✅ [Merchant] Using same token for merchant (initial connection):', shopData.merchant_id);
                }

                if (existingIndex >= 0) {
                    shops[existingIndex] = shopData;
                } else {
                    shops.push(shopData);
                }

                await chrome.storage.local.set({ connectedShops: shops });
                
                // 🔥 Firebase 업로드는 dashboard.js에서 처리 (background.js에서는 403 에러 발생)
                console.log('ℹ️ [Firebase] 샵 연결 완료 - Firebase 업로드는 dashboard.js에서 처리');

                return {
                    success: true,
                    shopId: finalShopId
                };
            }
            // 메인 계정 레벨 인증
            else if (mainAccountId || data.main_account_id) {
                const finalMainAccountId = (data.main_account_id || mainAccountId).toString();

                // shop_id_list와 merchant_id_list가 있으면 각각 저장
                const result = await chrome.storage.local.get(['connectedShops']);
                const shops = result.connectedShops || [];

                // shop_id_list 처리
                if (data.shop_id_list && Array.isArray(data.shop_id_list)) {
                    // 이전 메모들 불러오기
                    let shopMemos = {};
                    try {
                        const memoResult = await chrome.storage.local.get(['shopMemos']);
                        shopMemos = memoResult.shopMemos || {};
                    } catch (error) {
                        console.error('메모 불러오기 오류:', error);
                    }

                    for (const sid of data.shop_id_list) {
                        const shopIdStr = sid.toString();
                        const existingIndex = shops.findIndex(s => s.shop_id === shopIdStr);

                        // 이전 메모 복원
                        const savedMemo = shopMemos[shopIdStr] || '';
                        if (savedMemo) {
                            console.log(`✅ 샵 ${shopIdStr} 이전 메모 복원:`, savedMemo);
                        }

                        const shopData = {
                            shop_id: shopIdStr,
                            partner_id: partnerId.toString(),
                            partner_key: partnerKey, // ⚠️ 필수! API 서명에 사용
                            access_token: data.access_token,
                            refresh_token: data.refresh_token,
                            expires_in: data.expire_in || data.expires_in || 3600,
                            expire_date_time: new Date(Date.now() + (data.expire_in || data.expires_in || 3600) * 1000).toISOString(),
                            refresh_expire_date_time: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(), // 30일 후
                            main_account_id: finalMainAccountId,
                            environment: environment, // 환경 정보 저장
                            connected_at: new Date().toISOString(),
                            memo: savedMemo // 이전 메모 복원
                        };

                        // merchant_id_list에서 해당 shop_id에 매핑된 merchant_id 찾기 (가능한 경우)
                        // API 응답 구조에 따라 다를 수 있음. 보통 merchant_id_list는 merchant_id들의 리스트임.
                        // 여기서는 단순히 첫 번째 merchant_id를 사용하거나, 추후 로직 보강 필요.
                        // data.merchant_id_list가 있고 비어있지 않으면 저장
                        if (data.merchant_id_list && data.merchant_id_list.length > 0) {
                            // CBSC 샵의 경우 Merchant ID가 필수
                            shopData.merchant_id = data.merchant_id_list[0].toString();
                        }

                        // 샵 정보 가져오기 (이름 등)
                        try {
                            const shopInfo = await getShopInfo(shopIdStr, partnerId, partnerKey, data.access_token, environment);
                            if (shopInfo && shopInfo.shop_name) {
                                shopData.shop_name = shopInfo.shop_name;
                                shopData.region = shopInfo.region;
                            }
                        } catch (error) {
                            console.error('샵 정보 가져오기 실패:', error);
                        }

                        // Merchant 정보 가져오기 (CBSC 샵인 경우 merchant_name 조회)
                        if (shopData.merchant_id) {
                            try {
                                console.log('🏪 [연결] Merchant ID가 있어 merchant_name 조회:', shopData.merchant_id);
                                const merchantInfo = await getMerchantInfo(shopData.merchant_id, partnerId, partnerKey, data.access_token, environment);
                                if (merchantInfo && merchantInfo.merchant_name) {
                                    shopData.merchant_name = merchantInfo.merchant_name;
                                    shopData.merchant_region = merchantInfo.merchant_region;
                                    shopData.is_cbsc = true;
                                    console.log('🏪 [연결] Merchant Name 조회 성공:', merchantInfo.merchant_name);
                                }
                            } catch (error) {
                                console.error('Merchant 정보 가져오기 실패:', error);
                            }
                        }

                        // Merchant 토큰: 초기 연결 시 동일 토큰 사용 (code는 재사용 불가)
                        // main_account_id 인증 시 access_token이 Merchant API 권한을 포함하고 있음
                        // 이후 갱신 시 merchant_id로 갱신한 토큰을 merchant_access_token으로 저장
                        if (shopData.merchant_id) {
                            // 초기 연결 시에는 동일 토큰 사용 (Merchant API 권한 포함)
                            // ✅ KRSC: Merchant 토큰 expire_date_time도 함께 저장
                            const expiresInSeconds = data.expire_in || data.expires_in || 3600;
                            shopData.merchant_access_token = data.access_token;
                            shopData.merchant_refresh_token = data.refresh_token;
                            shopData.merchant_expire_date_time = new Date(Date.now() + expiresInSeconds * 1000).toISOString();
                            shopData.merchant_refresh_expire_date_time = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(); // 30일 후
                            console.log('✅ [Merchant] Using same token for merchant (initial connection):', shopData.merchant_id, 'shop:', shopIdStr);
                        }

                        if (existingIndex >= 0) {
                            shops[existingIndex] = shopData;
                        } else {
                            shops.push(shopData);
                        }
                    }
                }

                await chrome.storage.local.set({ connectedShops: shops });
                
                // 🔥 Firebase 업로드는 dashboard.js에서 처리 (background.js에서는 403 에러 발생)
                console.log('ℹ️ [Firebase] 샵 연결 완료 - Firebase 업로드는 dashboard.js에서 처리');

                return {
                    success: true,
                    mainAccountId: finalMainAccountId,
                    shopIdList: data.shop_id_list || [],
                    merchantIdList: data.merchant_id_list || []
                };
            }

            return {
                success: false,
                error: 'shop_id 또는 main_account_id를 확인할 수 없습니다.',
                details: data
            };
        } else {
            const errorMsg = data.message || data.error || '토큰 교환 실패';
            console.error('Token Exchange Failed:', errorMsg, data);
            return {
                success: false,
                error: errorMsg,
                details: data
            };
        }
    } catch (error) {
        console.error('Token Exchange Error:', error);
        return {
            success: false,
            error: error.message
        };
    }
}
