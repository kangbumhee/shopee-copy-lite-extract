async function copySelectedProducts() {
    // 옵션 이미지만 등록 모드 확인
    const optionImageOnly = document.getElementById('optionImageOnlyCheckbox')?.checked;
    const enableQoo10Copy = document.getElementById('enableQoo10Copy')?.checked;
    
    if (optionImageOnly && enableQoo10Copy) {
        // 옵션 이미지만 등록 모드
        await registerOptionImagesOnly();
        return;
    }
    
    // 선택된 타겟 샵 가져오기
    const selectedTargetShops = getSelectedTargetShops();
    const isGlobalCopy = document.getElementById('globalCopyCheckbox')?.checked;
    const enablePublish = document.getElementById('autoPublishCheckbox')?.checked && isGlobalCopy;
    
    // 큐텐 복사 옵션 확인
    const qoo10ShopCheckboxes = document.querySelectorAll('.qoo10-shop-checkbox:checked');
    const hasQoo10Target = enableQoo10Copy && qoo10ShopCheckboxes.length > 0;

    if (!currentSourceShopId) {
        showAlert('소스 샵을 선택하세요.', 'error');
        return;
    }

    // 타겟 샵이 없고 큐텐 복사도 활성화되지 않았으면 오류
    if (selectedTargetShops.length === 0 && !hasQoo10Target) {
        showAlert('타겟 샵을 1개 이상 선택하거나 큐텐 복사를 활성화하세요.', 'error');
        return;
    }

    console.log('Copy - Selected products:', Array.from(selectedProducts), 'Size:', selectedProducts.size);
    console.log('Copy - Target shops:', selectedTargetShops.map(s => s.shop_id));
    console.log('Copy - Global copy:', isGlobalCopy, 'Publish:', enablePublish);
    console.log('Copy - Qoo10 only:', hasQoo10Target && selectedTargetShops.length === 0);

    if (selectedProducts.size === 0) {
        showAlert('복사할 제품을 선택하세요.', 'error');
        return;
    }

    // 소스 샵이 타겟에 포함되어 있는지 체크 (타겟샵이 있을 때만)
    if (selectedTargetShops.length > 0 && selectedTargetShops.some(s => s.shop_id === parseInt(currentSourceShopId))) {
        showAlert('소스 샵을 타겟에서 제외하세요.', 'error');
        return;
    }

    const resultsContainer = document.getElementById('copyResults');

    // 쇼피 타겟샵이 있을 때만 쇼피 복사 진행
    if (selectedTargetShops.length > 0 && isGlobalCopy) {
        // 글로벌 상품 복사 + 퍼블리시 플로우
        resultsContainer.innerHTML = `
            <div class="loading">
                🌐 글로벌 상품 복사 중... 잠시만 기다려주세요.
                ${enablePublish ? '<br><span style="font-size: 12px;">📤 자동 퍼블리시가 활성화되어 있습니다.</span>' : ''}
            </div>
        `;

        try {
            const sourceShop = shops.find(s => String(s.shop_id) === String(currentSourceShopId));
            if (!sourceShop) {
                throw new Error('소스 샵 정보를 찾을 수 없습니다.');
            }

            // 선택된 상품들 처리
            const productsToProcess = Array.from(selectedProducts).map(productId => {
                return products.find(p => String(p.item_id) === String(productId)) || { item_id: productId };
            });

            const results = [];
            const summary = { total: productsToProcess.length, success: 0, failed: 0, publishSuccess: 0, publishFailed: 0, newGlobalItems: 0 };

            for (const product of productsToProcess) {
                try {
                    // 1. global_item_id 확인
                    let globalItemId = product.global_item_id;
                    
                    if (!globalItemId) {
                        // global_item_id 조회
                        const globalIdResult = await chrome.runtime.sendMessage({
                            action: 'getGlobalItemIdFromLocalItem',
                            shopId: sourceShop.shop_id,
                            itemId: product.item_id,
                            accessToken: sourceShop.merchant_access_token,
                            merchantId: sourceShop.merchant_id,
                            partnerId: sourceShop.partner_id || 2013644,
                            partnerKey: sourceShop.partner_key || '' // options에서 설정한 Partner Key 사용
                        });
                        
                        if (globalIdResult?.success) {
                            globalItemId = globalIdResult.globalItemId;
                        }
                    }

                    if (!globalItemId) {
                        results.push({
                            itemId: product.item_id,
                            itemName: product.item_name || product.item_id,
                            success: false,
                            error: '글로벌 상품 ID를 찾을 수 없습니다'
                        });
                        summary.failed++;
                        continue;
                    }

                    // 2. 이미 퍼블리시된 목록 조회
                    const publishedResult = await chrome.runtime.sendMessage({
                        action: 'getPublishedList',
                        merchantId: sourceShop.merchant_id,
                        partnerId: sourceShop.partner_id,
                        partnerKey: sourceShop.partner_key,
                        merchantAccessToken: sourceShop.merchant_access_token,
                        accessToken: sourceShop.access_token,
                        environment: sourceShop.environment || 'live',
                        globalItemId: globalItemId
                    });

                    const alreadyPublished = publishedResult?.publishedItems?.map(p => String(p.shop_id)) || [];

                    // 3. 각 타겟 샵에 퍼블리시
                    const publishResults = [];
                    
                    if (enablePublish) {
                        for (const targetShop of selectedTargetShops) {
                            // 이미 퍼블리시된 샵은 스킵
                            if (alreadyPublished.includes(String(targetShop.shop_id))) {
                                publishResults.push({
                                    shopId: targetShop.shop_id,
                                    region: targetShop.region,
                                    success: true,
                                    skipped: true,
                                    message: '이미 퍼블리시됨'
                                });
                                continue;
                            }

                            // 퍼블리시 실행
                            const publishResult = await chrome.runtime.sendMessage({
                                action: 'publishGlobalItem',
                                merchantId: sourceShop.merchant_id,
                                accessToken: sourceShop.merchant_access_token,
                                globalItemId: globalItemId,
                                shopId: targetShop.shop_id,
                                shopRegion: targetShop.shop_region || targetShop.region,
                                environment: sourceShop.environment || 'live'
                                // item: { original_price: ... } // 가격 설정 시
                            });

                            publishResults.push({
                                shopId: targetShop.shop_id,
                                region: targetShop.region,
                                success: publishResult.success,
                                itemId: publishResult.itemId,
                                error: publishResult.error
                            });

                            if (publishResult.success) {
                                summary.publishSuccess++;
                            } else {
                                summary.publishFailed++;
                            }
                        }
                    }

                    results.push({
                        itemId: product.item_id,
                        itemName: product.item_name || product.item_id,
                        globalItemId: globalItemId,
                        success: true,
                        publishResults: publishResults
                    });
                    summary.success++;

                } catch (error) {
                    results.push({
                        itemId: product.item_id,
                        itemName: product.item_name || product.item_id,
                        success: false,
                        error: error.message
                    });
                    summary.failed++;
                }
            }

            // 결과 표시
            displayGlobalCopyResults(results, summary, selectedTargetShops);

        } catch (error) {
            console.error('글로벌 복사 오류:', error);
            resultsContainer.innerHTML = `<div style="color: #e94560; padding: 16px;">❌ ${error.message}</div>`;
        }
    } else if (selectedTargetShops.length > 0) {
        // 기존 일반 복사 (첫 번째 타겟 샵에만 복사) - 타겟샵이 있을 때만
        const targetShopId = selectedTargetShops[0].shop_id;
        resultsContainer.innerHTML = '<div class="loading">🚀 복사 중... 잠시만 기다려주세요.</div>';

        try {
            const response = await chrome.runtime.sendMessage({
                action: 'copyProducts',
                sourceShopId: currentSourceShopId,
                targetShopId: targetShopId,
                productIds: Array.from(selectedProducts)
            });

            if (response && response.results) {
                displayCopyResults(response.results, targetShopId);
            } else {
                resultsContainer.innerHTML = `<div style="color: #e94560; padding: 16px;">❌ ${response?.error || '복사 실패'}</div>`;
            }
        } catch (error) {
            console.error('복사 오류:', error);
            resultsContainer.innerHTML = `<div style="color: #e94560; padding: 16px;">❌ ${error.message}</div>`;
        }
    } else {
        // 쇼피 타겟샵 없이 큐텐만 복사하는 경우
        console.log('📋 [Copy] 쇼피 타겟샵 없음 - 큐텐만 복사 진행');
    }

    // 큐텐 재팬 복사 처리 (항상 실행)
    await handleQoo10Copy();
}
