async function handleSearchQoo10ProductBySku(request, sendResponse) {
    try {
        const { sku, shopIndex = 0 } = request;
        console.log('🔍 [Qoo10] SKU로 상품 검색:', { sku, shopIndex });
        
        const result = await chrome.storage.local.get(['qoo10Shops']);
        const shop = result.qoo10Shops?.[shopIndex];
        
        if (!shop || !shop.certKey) {
            sendResponse({ success: false, error: '샵 정보 없음' });
            return;
        }
        
        const apiKey = shop.certKey;
        
        // GetAllGoodsInfo로 전체 상품 조회
        const url = `https://api.qoo10.jp/GMKT.INC.Front.QAPIService/Giosis.qapi?v=1.0&method=ItemsLookup.GetAllGoodsInfo&key=${apiKey}&ItemStatus=S2&Page=1`;
        
        console.log('🔍 [Qoo10] 상품 목록 조회 API 호출');
        
        const response = await fetch(url);
        const data = await response.json();
        
        if (data.ResultCode !== 0 || !data.ResultObject?.Items) {
            console.warn('⚠️ [Qoo10] 상품 목록 조회 실패:', data.ResultMsg);
            sendResponse({ success: false, error: data.ResultMsg || '상품 목록 조회 실패' });
            return;
        }
        
        const items = data.ResultObject.Items;
        console.log(`🔍 [Qoo10] 총 ${items.length}개 상품에서 "${sku}" 검색 중...`);
        
        // SellerCode에서 SKU 부분 일치 검색
        const foundItem = items.find(item => {
            const sellerCode = item.SellerCode || '';
            // SKU가 SellerCode에 포함되어 있는지 확인
            return sellerCode.includes(sku);
        });
        
        if (foundItem) {
            console.log('✅ [Qoo10] 상품 찾음:', foundItem.ItemCode, '-', foundItem.SellerCode?.substring(0, 50));
            sendResponse({ 
                success: true, 
                gdNo: foundItem.ItemCode,
                sellerCode: foundItem.SellerCode
            });
        } else {
            console.warn('⚠️ [Qoo10] SKU와 일치하는 상품 없음:', sku);
            sendResponse({ success: false, error: '상품을 찾을 수 없음' });
        }
    } catch (error) {
        console.error('❌ [Qoo10] 상품 검색 오류:', error);
        sendResponse({ success: false, error: error.message });