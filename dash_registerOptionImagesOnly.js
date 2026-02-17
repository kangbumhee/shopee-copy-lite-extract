async function registerOptionImagesOnly() {
    const optionImageOnly = document.getElementById('optionImageOnlyCheckbox')?.checked;
    if (!optionImageOnly) return;
    
    const enableQoo10Copy = document.getElementById('enableQoo10Copy')?.checked;
    if (!enableQoo10Copy) {
        showAlert('큐텐 복사를 활성화해주세요.', 'error');
        return;
    }
    
    // 선택된 큐텐 샵 가져오기
    const selectedQoo10Shops = await getSelectedQoo10Shops();
    if (!selectedQoo10Shops || selectedQoo10Shops.length === 0) {
        showAlert('큐텐 샵을 1개 이상 선택해주세요.', 'error');
        return;
    }
    
    // 선택된 상품 ID 수집 (체크박스에서 직접 가져오기 - copySelectedProducts와 동일한 방식)
    let selectedProductIds = Array.from(selectedProducts);
    
    // selectedProducts가 비어있으면 체크박스에서 직접 수집
    if (selectedProductIds.length === 0) {
        const checkedBoxes = document.querySelectorAll('.product-checkbox:checked, input[type="checkbox"][data-product-id]:checked');
        selectedProductIds = Array.from(checkedBoxes).map(cb => {
            return cb.dataset.productId || 
                   cb.dataset.product_id ||
                   cb.closest('[data-item-id]')?.dataset.itemId ||
                   cb.closest('[data-itemId]')?.dataset.itemId ||
                   cb.closest('tr')?.dataset.itemId;
        }).filter(Boolean);
        
        console.log('📦 체크박스에서 직접 수집한 상품 ID:', selectedProductIds);
    }
    
    if (selectedProductIds.length === 0) {
        showAlert('처리할 제품을 선택하세요.', 'error');
        return;
    }
    
    // 선택된 상품 정보 가져오기 (copySelectedProducts와 동일한 방식)
    const productsToProcess = selectedProductIds.map(productId => {
        return products.find(p => String(p.item_id) === String(productId));
    }).filter(p => p); // undefined 제거
    
    if (productsToProcess.length === 0) {
        console.warn('⚠️ 선택된 상품 ID:', selectedProductIds);
        console.warn('⚠️ products 배열 길이:', products.length);
        showAlert('선택한 제품의 상세 정보를 찾을 수 없습니다. 제품 목록을 다시 불러와주세요.', 'error');
        return;
    }
    
    console.log('📷 [옵션 이미지만 등록] 시작:', productsToProcess.length, '개 상품');
    
    const resultsContainer = document.getElementById('copyResults');
    resultsContainer.innerHTML = `
        <div style="padding: 16px; background: #fff8e1; border: 1px solid #ffcc02; border-radius: 8px;">
            <div style="font-weight: bold; color: #f57c00; margin-bottom: 8px;">📷 옵션 이미지만 등록 진행 중...</div>
            <div style="font-size: 12px; color: #666;">
                상품 ${productsToProcess.length}개 × 샵 ${selectedQoo10Shops.length}개 = 총 ${productsToProcess.length * selectedQoo10Shops.length}개 처리 시도
            </div>
        </div>
    `;
    
    const results = {
        success: 0,
        failed: 0,
        skipped: 0
    };
    
    for (const product of productsToProcess) {
        // 옵션 이미지 확인
        const tierVariation = product.tier_variation || [];
        const hasOptionImages = tierVariation.some(tier => 
            tier.option_list?.some(opt => opt.image?.image_url || opt.image_url)
        );
        
        if (!hasOptionImages) {
            console.log('⏭️ 옵션 이미지 없음, 건너뜀:', product.item_id);
            results.skipped++;
            continue;
        }
        
        // 각 큐텐 샵에 대해 처리
        for (const shop of selectedQoo10Shops) {
            try {
                // SKU로 Qoo10 상품 찾기 - 여러 소스에서 찾기
                let sku = product.item_sku || product.parent_sku || '';
                
                // item_sku가 비어있으면 model_list에서 첫 번째 model_sku 사용
                if (!sku && product.model_list && product.model_list.length > 0) {
                    sku = product.model_list[0].model_sku;
                    console.log('📦 model_list에서 SKU 가져옴:', sku);
                }
                
                // 그래도 없으면 item_id 사용
                if (!sku) {
                    console.warn('⚠️ SKU 없음, item_id 사용:', product.item_id);
                    sku = String(product.item_id);
                }
                
                // Qoo10 검색용 SKU 정규화 (색상명 제거)
                // 예: "PKM 1064902 Yellow" -> "PKM 1064902"
                const normalizedSku = normalizeSkuForQoo10(sku);
                console.log('🔍 SKU로 Qoo10 상품 검색:', sku, '→', normalizedSku);
                
                const shopIndex = selectedQoo10Shops.indexOf(shop);
                const searchResponse = await chrome.runtime.sendMessage({
                    action: 'searchQoo10ProductBySku',
                    sku: normalizedSku,  // 정규화된 SKU 사용
                    shopIndex: shopIndex
                });
                
                if (!searchResponse?.success || !searchResponse.gdNo) {
                    console.warn('⚠️ Qoo10 상품을 찾을 수 없음:', sku);
                    results.skipped++;
                    continue;
                }
                
                const gdNo = searchResponse.gdNo;
                console.log(`📷 [옵션 이미지] 상품 찾음: ${sku} → ${gdNo}`);
                
                // 옵션 이미지 등록
                const registerResponse = await chrome.runtime.sendMessage({
                    action: 'registerQoo10OptionImages',
                    gdNo: gdNo,
                    tierVariation: tierVariation,
                    shopIndex: shopIndex
                });
                
                if (registerResponse?.success) {
                    console.log(`✅ 옵션 이미지 등록 성공: ${gdNo}`);
                    results.success++;
                } else {
                    console.error(`❌ 옵션 이미지 등록 실패: ${gdNo} - ${registerResponse?.error}`);
                    results.failed++;
                }
                
                // 요청 간 딜레이
                await new Promise(resolve => setTimeout(resolve, 2000));
                
            } catch (error) {
                console.error('❌ 오류:', error);
                results.failed++;
            }
        }
    }
    
    // 결과 표시
    resultsContainer.innerHTML = `
        <div style="padding: 16px; background: #e8f5e9; border: 1px solid #4caf50; border-radius: 8px;">
            <div style="font-weight: bold; color: #2e7d32; margin-bottom: 12px;">📷 옵션 이미지 등록 완료!</div>
            <div style="font-size: 14px; line-height: 1.8;">
                <div style="color: #2e7d32;">✅ 성공: ${results.success}건</div>
                ${results.failed > 0 ? `<div style="color: #c62828;">❌ 실패: ${results.failed}건</div>` : ''}
                ${results.skipped > 0 ? `<div style="color: #f57c00;">⏭️ 건너뜀: ${results.skipped}건</div>` : ''}
            </div>
        </div>
    `;
    