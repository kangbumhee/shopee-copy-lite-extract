async function publishGlobalItem({ merchantId, partnerId, partnerKey, accessToken, environment, globalItemId, targetShops, priceMapping, shopId, shopRegion, sourceGlobalItemId, sourceMerchantId }) {
    try {
        // ===== 최신 merchant 토큰 가져오기 및 검증 =====
        const storageData = await chrome.storage.local.get(['connectedShops']);
        const connectedShops = storageData.connectedShops || [];
        const merchantShop = connectedShops.find(s => String(s.merchant_id) === String(merchantId));
        
        if (merchantShop) {
            try {
                // ✅ KRSC: Merchant 토큰 만료 검증 및 갱신
                accessToken = await ensureValidMerchantToken(merchantShop, merchantId);
                console.log('✅ [publishGlobalItem] Merchant token validated/refreshed');
            } catch (error) {
                // 토큰 검증 실패 시 기존 로직 유지 (fallback)
                if (merchantShop?.merchant_access_token) {
                    accessToken = merchantShop.merchant_access_token;
                    console.log('⚠️ [publishGlobalItem] Token validation failed, using stored token:', error.message);
                } else {
                    throw new Error(`Merchant token validation failed: ${error.message}`);
                }
            }
        }
        // ===== 최신 merchant 토큰 가져오기 및 검증 끝 =====
        
        const finalPartnerId = partnerId || 2013644;
        const finalPartnerKey = partnerKey || ''; // 호출 측에서 partnerKey 전달 필요 (options 등)
        console.log('🚀 [publishGlobalItem] 글로벌 아이템 퍼블리시 시작:', { globalItemId, targetShops, shopId, shopRegion });
        
        // 1. 퍼블리시 가능한 샵 목록 조회
        const publishableResult = await getPublishableShop({
            merchantId, partnerId: finalPartnerId, partnerKey: finalPartnerKey, accessToken, environment, globalItemId
        });
        
        if (!publishableResult.success) {
            return { success: false, error: `퍼블리시 가능한 샵 조회 실패: ${publishableResult.error}` };
        }
        
        console.log('🌐 [publishGlobalItem] 퍼블리시 가능한 샵:', publishableResult.publishableShops);
        
        // 2. 타겟 샵 필터링 (퍼블리시 가능한 샵 중에서만)
        // targetShops가 없으면 shopId와 shopRegion으로부터 생성
        let validTargetShops = [];
        if (!targetShops || targetShops.length === 0) {
            // shopId와 shopRegion이 있으면 단일 샵으로 처리
            if (shopId && shopRegion) {
                validTargetShops = [{
                    shop_id: shopId,
                    region: shopRegion
                }];
            } else {
                return { success: false, error: 'targetShops 또는 shopId/shopRegion이 필요합니다.' };
            }
        } else {
        const publishableShopIds = new Set(publishableResult.publishableShops.map(s => String(s.shop_id)));
            validTargetShops = targetShops.filter(ts => publishableShopIds.has(String(ts.shop_id)));
        
        if (validTargetShops.length === 0) {
            return { success: false, error: '퍼블리시 가능한 타겟 샵이 없습니다.' };
            }
        }
        
        console.log('🌐 [publishGlobalItem] 유효한 타겟 샵:', validTargetShops);
        
        // ===== 소스 글로벌 상품의 로컬 아이템별 가격 조회 =====
        let sourceLocalPrices = {};
        if (sourceGlobalItemId && sourceMerchantId) {
            try {
                console.log('🔍 [publishGlobalItem] 소스 글로벌 상품의 로컬 가격 조회 중...');
                
                // 소스 머천트의 토큰 가져오기
                const sourceStorage = await chrome.storage.local.get(['connectedShops']);
                const sourceConnectedShops = sourceStorage.connectedShops || [];
                const sourceShop = sourceConnectedShops.find(s => String(s.merchant_id) === String(sourceMerchantId));
                const sourceAccessToken = sourceShop?.merchant_access_token || accessToken;
                
                if (!sourceShop) {
                    console.warn('⚠️ [publishGlobalItem] 소스 머천트 샵을 찾을 수 없습니다:', sourceMerchantId);
                } else {
                    console.log('✅ [publishGlobalItem] 소스 머천트 토큰 찾음:', sourceShop.shop_name || sourceShop.shop_id);
                }
                
                // 소스 글로벌 상품의 퍼블리시된 로컬 아이템 목록 조회
                const sourceGlobalInfo = await getGlobalItemInfo({
                    merchantId: sourceMerchantId,
                    partnerId: finalPartnerId,
                    partnerKey: finalPartnerKey,
                    accessToken: sourceAccessToken,
                    environment,
                    globalItemId: sourceGlobalItemId
                });
                
                if (sourceGlobalInfo.success && sourceGlobalInfo.globalItemData) {
                    const localItems = sourceGlobalInfo.globalItemData.local_item_list || sourceGlobalInfo.globalItemData.item_list || [];
                    console.log('📦 [publishGlobalItem] 소스의 퍼블리시된 로컬 아이템:', localItems.length, '개');
                    
                    // 각 로컬 아이템의 가격 조회
                    for (const localItem of localItems) {
                        const region = localItem.region || localItem.shop_region;
                        if (!region) continue;
                        
                        try {
                            // 소스 머천트의 해당 지역 샵에서 상품 모델 가격 조회
                            const modelListResult = await getGlobalModelList({
                                merchantId: sourceMerchantId,
                                shopId: localItem.shop_id,
                                partnerId: finalPartnerId,
                                partnerKey: finalPartnerKey,
                                accessToken: sourceAccessToken,
                                environment,
                                globalItemId: sourceGlobalItemId
                            });
                            
                            if (modelListResult.success && modelListResult.globalModelList) {
                                sourceLocalPrices[region.toUpperCase()] = modelListResult.globalModelList.map(m => ({
                                    tier_index: m.tier_index,
                                    original_price: m.price_info?.original_price || m.original_price || 0
                                }));
                                console.log(`✅ [publishGlobalItem] ${region} 소스 로컬 가격:`, sourceLocalPrices[region.toUpperCase()]);
                            }
                        } catch (e) {
                            console.warn(`⚠️ [publishGlobalItem] ${region} 가격 조회 실패:`, e.message);
                        }
                    }
                } else {
                    console.warn('⚠️ [publishGlobalItem] 소스 글로벌 상품 정보 조회 실패:', sourceGlobalInfo.error);
                }
            } catch (e) {
                console.warn('⚠️ [publishGlobalItem] 소스 로컬 가격 조회 실패:', e.message);
            }
        }
        // ===== 소스 글로벌 상품의 로컬 아이템별 가격 조회 끝 =====
        
        // ===== 글로벌 상품 모델 정보 조회하여 가격 가져오기 =====
        let globalModelPrices = [];
        if (!priceMapping || Object.keys(priceMapping).length === 0) {
            try {
                console.log('🔍 [publishGlobalItem] 글로벌 상품 모델 정보 조회 중...');
                
                // shopId가 없으면 첫 번째 타겟 샵의 shop_id 사용
                const targetShopId = shopId || (validTargetShops.length > 0 ? validTargetShops[0].shop_id : null);
                
                if (!targetShopId) {
                    console.warn('⚠️ [publishGlobalItem] shopId가 없어 모델 정보 조회를 건너뜁니다.');
                } else {
                    const globalModelListResult = await getGlobalModelList({
                        merchantId,
                        shopId: targetShopId,
                        partnerId: finalPartnerId,
                        partnerKey: finalPartnerKey,
                        accessToken,
                        environment,
                        globalItemId
                    });
                    
                    if (globalModelListResult.success && globalModelListResult.globalModelList) {
                        const globalModels = globalModelListResult.globalModelList;
                        
                        // 모델이 있는 경우
                        if (globalModels.length > 0) {
                            globalModelPrices = globalModels.map(model => ({
                                tier_index: model.tier_index,
                                original_price: model.price_info?.original_price || model.original_price || 0
                            }));
                            console.log('✅ [publishGlobalItem] 모델 가격 정보:', globalModelPrices);
                        } else {
                            // 단일 상품인 경우 (모델이 없음)
                            console.log('ℹ️ [publishGlobalItem] 모델이 없는 단일 상품입니다.');
                        }
                    } else {
                        console.warn('⚠️ [publishGlobalItem] 모델 정보 조회 실패:', globalModelListResult.error);
                    }
                }
            } catch (e) {
                console.warn('⚠️ [publishGlobalItem] 모델 정보 조회 실패:', e.message);
            }
        }
        // ===== 글로벌 상품 모델 정보 조회 끝 =====
        
        // 3. 샵별 가격 정보 구성
        const shopRegionPrices = validTargetShops.map(ts => {
            const shopPublishInfo = publishableResult.publishableShops.find(p => String(p.shop_id) === String(ts.shop_id));
            const entry = {
                shop_id: parseInt(ts.shop_id),  // ★ 정수로 변환 (API 요구사항)
                shop_region: shopPublishInfo?.shop_region || ts.shop_region || ts.region
            };
            
            // priceMapping에서 해당 샵의 가격 정보 가져오기
            if (priceMapping && priceMapping[ts.shop_id]) {
                const pm = priceMapping[ts.shop_id];
                if (pm.item_price !== undefined) {
                    entry.item_price = pm.item_price;
                }
                if (pm.model_price && pm.model_price.length > 0) {
                    entry.model_price = pm.model_price;
                }
            }
            // 소스 샵의 로컬 가격 사용 (최우선)
            else if (sourceLocalPrices[entry.shop_region?.toUpperCase()]) {
                entry.model_price = sourceLocalPrices[entry.shop_region.toUpperCase()];
                console.log(`📌 [publishGlobalItem] ${entry.shop_region} 샵에 소스 로컬 가격 적용:`, entry.model_price);
            }
            // priceMapping이 없으면 글로벌 상품에서 가져온 가격 사용
            else if (globalModelPrices.length > 0) {
                entry.model_price = globalModelPrices;
                console.log(`📌 [publishGlobalItem] ${entry.shop_region} 샵에 글로벌 가격 적용:`, globalModelPrices);
            }
            
            return entry;
        });
        
        // 4. 퍼블리시 태스크 생성
        const createResult = await createPublishTask({
            merchantId, partnerId: finalPartnerId, partnerKey: finalPartnerKey, accessToken, environment, globalItemId, shopRegionPrices
        });
        
        if (!createResult.success) {
            return { success: false, error: `퍼블리시 태스크 생성 실패: ${createResult.error}` };
        }
        
        console.log('🌐 [publishGlobalItem] 퍼블리시 태스크 생성됨:', createResult.publishTaskId);
        
        // 5. 퍼블리시 완료 대기
        const finalResult = await waitForPublishTaskCompletion({
            merchantId, partnerId: finalPartnerId, partnerKey: finalPartnerKey, accessToken, environment,
            publishTaskId: createResult.publishTaskId
        });
        
        return {
            success: finalResult.success,
            publishTaskId: createResult.publishTaskId,
            status: finalResult.status,
            successItems: finalResult.successItems || [],
            failedItems: finalResult.failedItems || [],
            error: finalResult.error
        };
        
    } catch (error) {
        console.error('❌ [publishGlobalItem] Error:', error);
        return { success: false, error: error.message };
    }
}

// ===============================
// 퍼블리시 관련 메시지 핸들러
// ===============================
