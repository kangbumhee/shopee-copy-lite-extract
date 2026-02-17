async function handleRegisterQoo10Product(request) {
    // qoo10ShopConfig로 받아야 함 (dashboard.js에서 보내는 이름)
    const { shopeeProduct, qoo10ShopConfig, enableTranslation, deepLApiKey } = request;
    
    // shopConfig 대신 qoo10ShopConfig 사용
    const shopConfig = qoo10ShopConfig;
    
    if (!shopConfig) {
        throw new Error('qoo10ShopConfig가 전달되지 않았습니다');
    }
    
    try {
        console.log('📋 [Qoo10] 상품 등록 시작:', {
            productName: shopeeProduct.item_name,
            shopName: shopConfig.shopName,
            enableTranslation
        });
        
        // 쇼피 상품 데이터를 큐텐 형식으로 변환
        const qoo10Product = await convertShopeeToQoo10(shopeeProduct, {
            enableTranslation,
            deepLApiKey
        });
        
        // 건너뛰기 요청이 있으면 건너뛰기
        if (qoo10Product.skip) {
            console.log('⏭️ [Qoo10] 상품 건너뛰기:', qoo10Product.reason);
            return {
                success: false,
                skip: true,
                message: qoo10Product.reason || '상품이 건너뛰어졌습니다',
                productName: shopeeProduct.item_name
            };
        }
        
        // 첫 번째 시도: 원본 SKU로 등록
        try {
            const result = await registerQoo10Product(qoo10Product, shopConfig);
            return result;
        } catch (firstError) {
            // SKU 중복 에러인 경우 타임스탬프 추가해서 재시도
            if (firstError.message && firstError.message.includes('duplicate seller code')) {
                console.log('⚠️ [Qoo10] SKU 중복 에러, 타임스탬프 추가 후 재시도...');
                
                const timestamp = Date.now().toString().slice(-6);
                qoo10Product.sellerCode = `${qoo10Product.sellerCode}_${timestamp}`;
                
                console.log('🔄 [Qoo10] 새 SKU:', qoo10Product.sellerCode);
                
                const retryResult = await registerQoo10Product(qoo10Product, shopConfig);
                return retryResult;
            } else {
                // 다른 에러는 그대로 throw
                throw firstError;
            }
        }
        
    } catch (error) {
        console.error('❌ [Qoo10] 상품 등록 핸들러 오류:', error);
        throw error;
    }