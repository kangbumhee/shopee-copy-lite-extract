async function loadProducts(page = 1) {
    const shopId = document.getElementById('sourceShopSelect')?.value;
    if (!shopId) {
        showAlert('소스 샵을 선택하세요.', 'error');
        return;
    }

    const keyword = document.getElementById('productSearchInput')?.value.trim();
    const pageSizeSelect = document.getElementById('copyPageSizeSelect');
    const pageSize = pageSizeSelect ? parseInt(pageSizeSelect.value) : 50;
    const researchMode = document.getElementById('productResearchCheckbox')?.checked || false;

    // 재검색 모드: 현재 표시된 제품들에서만 검색
    if (researchMode && products.length > 0 && keyword) {
        const filtered = products.filter(product => {
            const searchText = keyword.toLowerCase();
            const itemName = (product.item_name || '').toLowerCase();
            const itemSku = (product.item_sku || '').toLowerCase();
            const parentSku = (product.parent_sku || product.item_sku || '').toLowerCase();
            const itemId = String(product.item_id || '');
            // 옵션(Model) SKU도 검색
            const modelSkus = (product.model_list || [])
                .map(m => (m.model_sku || '').toLowerCase())
                .join(' ');
            return itemName.includes(searchText) || itemSku.includes(searchText) || 
                   parentSku.includes(searchText) || itemId.includes(searchText) ||
                   modelSkus.includes(searchText);
        });

        filteredProducts = filtered;
        totalProducts = filtered.length; // 재검색 모드: 필터링된 제품 수로 설정

        // 재검색 모드에서도 자동 선택 비활성화
        // if (keyword && keyword.trim()) {
        //     filtered.forEach(product => {
        //         selectedProducts.add(String(product.item_id));
        //     });
        //     console.log(`✅ 재검색 모드: "${keyword}"로 ${filtered.length}개 제품 자동 선택됨`);
        //     updateSelectedCount();
        // }
        
        // ✅ 최근 검색어 저장
        if (keyword && keyword.trim().length >= 2) {
            saveRecentProductSearch(keyword, copySearchType || 'title');
        }
        
        console.log(`📋 재검색 완료: ${filtered.length}개 제품 (자동 선택 비활성화)`);

        displayProducts(filteredProducts);

        const container = document.getElementById('productsContainer');
        if (container && filtered.length === 0) {
            container.innerHTML = '<div class="empty-state">검색된 제품이 없습니다.</div>';
        }

        updatePagination();
        return;
    }

    if (currentSourceShopId !== shopId) {
        currentSourceShopId = shopId;
        currentPage = 1;
        selectedProducts.clear();
        updateSelectedCount();
    } else {
        currentPage = page;
    }

    const container = document.getElementById('productsContainer');
    container.innerHTML = '<div class="loading">⏳ 제품을 불러오는 중...</div>';

    try {
        // ★ SKU 검색 시 현재 로드된 제품에서 먼저 model_sku 검색 (빠른 검색)
        if (copySearchType === 'sku' && keyword && products.length > 0) {
            const searchText = keyword.toLowerCase().trim();
            const localFiltered = products.filter(product => {
                const itemSku = (product.item_sku || '').toLowerCase();
                const parentSku = (product.parent_sku || '').toLowerCase();
                // 옵션(Model) SKU도 검색
                const modelSkus = (product.model_list || [])
                    .map(m => (m.model_sku || '').toLowerCase())
                    .join(' ');
                return itemSku.includes(searchText) || parentSku.includes(searchText) || modelSkus.includes(searchText);
            });
            
            if (localFiltered.length > 0) {
                console.log(`🏷️ [SKU 로컬 검색] "${keyword}"로 ${localFiltered.length}개 제품 발견 (Model SKU 포함)`);
                filteredProducts = localFiltered;
                totalProducts = localFiltered.length; // SKU 로컬 검색: 필터링된 제품 수로 설정
                
                // 검색된 제품 자동 선택 비활성화
                // localFiltered.forEach(product => {
                //     selectedProducts.add(String(product.item_id));
                // });
                // updateSelectedCount();
                console.log(`📋 SKU 로컬 검색 완료: ${localFiltered.length}개 제품`);
                
                // 최근 검색어 저장
                if (keyword.trim().length >= 2) {
                    saveRecentProductSearch(keyword, 'sku');
                }
                
                displayProducts(filteredProducts);
                updatePagination();
                return;
            }
            console.log(`🏷️ [SKU 로컬 검색] 현재 로드된 제품에서 "${keyword}" 없음. API 검색 시도...`);
        }
        
        const response = await chrome.runtime.sendMessage({
            action: 'getProducts',
            shopId: shopId,
            page: currentPage,
            pageSize: pageSize,
            keyword: keyword,
            searchType: copySearchType // 검색 타입 전달 ('title' 또는 'sku')
        });

        if (response && response.success) {
            products = response.products || [];
            // API에서 받은 total 값을 totalProducts에 저장
            totalProducts = response.total || 0;
            console.log(`📊 [LoadProducts] API returned total: ${response.total}, products: ${products.length}`);
            filteredProducts = [...products];
            
            // ★ SKU 검색 결과가 0개이고 keyword가 있으면, 전체 목록에서 model_sku로 재검색
            if (copySearchType === 'sku' && keyword && filteredProducts.length === 0) {
                console.log(`🏷️ [SKU API 검색] 결과 없음. 전체 목록 로드 후 Model SKU 검색 시도...`);
                
                // 전체 목록 가져오기 (keyword 없이)
                const allResponse = await chrome.runtime.sendMessage({
                    action: 'getProducts',
                    shopId: shopId,
                    page: 1,
                    pageSize: 100,
                    keyword: '',
                    searchType: 'title'
                });
                
                if (allResponse && allResponse.success && allResponse.products?.length > 0) {
                    products = allResponse.products;
                    const searchText = keyword.toLowerCase().trim();
                    
                    // Model SKU 포함해서 필터링
                    const skuFiltered = products.filter(product => {
                        const itemSku = (product.item_sku || '').toLowerCase();
                        const parentSku = (product.parent_sku || '').toLowerCase();
                        const modelSkus = (product.model_list || [])
                            .map(m => (m.model_sku || '').toLowerCase())
                            .join(' ');
                        return itemSku.includes(searchText) || parentSku.includes(searchText) || modelSkus.includes(searchText);
                    });
                    
                    if (skuFiltered.length > 0) {
                        console.log(`🏷️ [SKU Model 검색] "${keyword}"로 ${skuFiltered.length}개 제품 발견!`);
                        filteredProducts = skuFiltered;
                        totalProducts = skuFiltered.length;
                        
                        // 검색된 제품 자동 선택 비활성화
                        // skuFiltered.forEach(product => {
                        //     selectedProducts.add(String(product.item_id));
                        // });
                        // updateSelectedCount();
                        console.log(`📋 SKU Model 검색 완료: ${skuFiltered.length}개 제품`);
                        
                        displayProducts(filteredProducts);
                        updatePagination();
                        return;
                    }
                }
            }

            // 검색어가 있어도 자동 선택 안 함 (사용자가 직접 선택)
            // if (keyword && keyword.trim()) { ... }
            console.log(`📋 검색 완료: ${filteredProducts.length}개 제품 (자동 선택 비활성화)`);

            displayProducts(filteredProducts);
            updatePagination();
        } else {
            container.innerHTML = `<div class="empty-state">❌ ${response?.error || '제품을 불러올 수 없습니다.'}</div>`;
        }
    } catch (error) {
        console.error('제품 로드 오류:', error);
        container.innerHTML = `<div class="empty-state">❌ ${error.message}</div>`;
    }
}

function displayProducts(productList) {
    const container = document.getElementById('productsContainer');

    if (!productList || productList.length === 0) {
        container.innerHTML = '<div class="empty-state">제품이 없습니다.</div>';
        return;