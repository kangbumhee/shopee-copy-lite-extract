async function convertShopeeToQoo10(shopeeProduct, options = {}) {
    const { enableTranslation = false, deepLApiKey = '' } = options;
    
    // 상품 컨텍스트 설정 (다이얼로그에서 사용)
    setProductContext(
        shopeeProduct.item_name || '(상품명 없음)',
        shopeeProduct.item_sku || '',
        shopeeProduct.price_info?.[0]?.current_price || 0
    );
    
    console.log('🔄 [Qoo10] 상품 변환 시작:', shopeeProduct.item_name);
    
    // 상품명
    let title = shopeeProduct.item_name || shopeeProduct.name || '';
    
    // 상품 설명 추출
    let description = '';
    if (shopeeProduct.description_info?.extended_description?.field_list) {
        description = shopeeProduct.description_info.extended_description.field_list
            .filter(f => f.field_type === 'text')
            .map(f => f.text)
            .join('\n');
        console.log('📝 [Qoo10] description_info에서 추출:', description.substring(0, 50));
    } else if (shopeeProduct.description) {
        description = shopeeProduct.description;
        console.log('📝 [Qoo10] description에서 추출:', description.substring(0, 50));
    }
    
    // 빈 값이면 기본 설명 설정
    if (!description || description.trim() === '') {
        description = '<p>韓国から直送！高品質な商品をお届けします。</p>';
        console.log('📝 [Qoo10] 기본 설명 사용');
    }
    
    // 이미지 URL 추출 (최대 9장)
    let images = [];
    const baseImageUrl = 'https://cf.shopee.sg/file/';
    
    // 방법 1: product_images.images (API v4 형식 - 가장 정확)
    if (shopeeProduct.product_images?.images && Array.isArray(shopeeProduct.product_images.images)) {
        images = shopeeProduct.product_images.images
            .filter(id => id && typeof id === 'string')
            .map(id => id.startsWith('http') ? id : baseImageUrl + id);
        console.log('📷 [Qoo10] product_images.images에서 이미지 추출:', images.length);
    }
    
    // 방법 2: image.image_url_list (이전 API 형식)
    if (images.length === 0 && shopeeProduct.image?.image_url_list && Array.isArray(shopeeProduct.image.image_url_list)) {
        images = shopeeProduct.image.image_url_list.filter(url => url && typeof url === 'string');
        console.log('📷 [Qoo10] image.image_url_list에서 이미지 추출:', images.length);
    }
    
    // 방법 3: images 배열 (문자열 배열)
    if (images.length === 0 && shopeeProduct.images && Array.isArray(shopeeProduct.images)) {
        if (typeof shopeeProduct.images[0] === 'string') {
            images = shopeeProduct.images
                .filter(id => id && typeof id === 'string')
                .map(id => id.startsWith('http') ? id : baseImageUrl + id);
        } else if (shopeeProduct.images[0]?.url) {
            images = shopeeProduct.images.map(img => img.url || img.image_url || '').filter(url => url);
        }
        console.log('📷 [Qoo10] images 배열에서 이미지 추출:', images.length);
    }
    
    // 방법 4: item.image (단일 대표 이미지만 있는 경우)
    if (images.length === 0 && shopeeProduct.item?.image) {
        const imgId = shopeeProduct.item.image;
        images = [imgId.startsWith('http') ? imgId : baseImageUrl + imgId];
        console.log('📷 [Qoo10] item.image에서 이미지 추출:', images.length);
    }
    
    // 방법 5: image 필드 (단일 이미지 ID)
    if (images.length === 0 && shopeeProduct.image && typeof shopeeProduct.image === 'string') {
        const imgId = shopeeProduct.image;
        images = [imgId.startsWith('http') ? imgId : baseImageUrl + imgId];
        console.log('📷 [Qoo10] image 필드에서 이미지 추출:', images.length);
    }
    
    // 최대 9장으로 제한
    images = images.slice(0, 9);
    
    // 대표 이미지 (첫 번째)
    const mainImage = images[0] || '';
    // 추가 이미지 (2번째부터 최대 8장)
    const additionalImages = images.slice(1);
    
    console.log('🖼️ [Qoo10] 최종 이미지:', { 
        total: images.length,
        mainImage: mainImage.substring(0, 80), 
        additionalCount: additionalImages.length
    });
    
    // 동영상 URL 추출 및 변환
    let videoUrl = '';
    if (shopeeProduct.video_info && shopeeProduct.video_info.length > 0) {
        let rawVideoUrl = shopeeProduct.video_info[0].video_url || '';
        
        if (rawVideoUrl) {
            // Shopee 동영상 URL 도메인 변환
            // cvf.shopee.sg/file/api/v4/... → down-zl-sg.vod.susercontent.com/api/v4/...
            videoUrl = rawVideoUrl
                .replace('https://cvf.shopee.sg/file/api/v4/', 'https://down-zl-sg.vod.susercontent.com/api/v4/')
                .replace('https://cvf.shopee.com/file/api/v4/', 'https://down-zl-sg.vod.susercontent.com/api/v4/');
            
            console.log('🎬 [Qoo10] 원본 동영상 URL:', rawVideoUrl);
            console.log('🎬 [Qoo10] 변환된 동영상 URL:', videoUrl);
        }
    }
    
    // SKU
    const sellerCode = shopeeProduct.item_sku || `SHOPEE_${shopeeProduct.item_id}`;
    
    // 가격 (SGD -> JPY 변환)
    const originalPrice = shopeeProduct.price_info?.[0]?.current_price || 
                          shopeeProduct.price_info?.[0]?.original_price || 
                          shopeeProduct.original_price || 
                          shopeeProduct.price || 
                          0;
    const price = calculateJpyPrice(originalPrice);
    
    // 재고
    const stock = shopeeProduct.stock_info_v2?.summary_info?.total_available_stock ||
                  shopeeProduct.stock ||
                  100;
    
    // 카테고리 매핑
    const categoryCode = mapShopeeToQoo10Category(shopeeProduct);
    
    // 판매 종료일 (30년 후)
    const expireDate = new Date();
    expireDate.setFullYear(expireDate.getFullYear() + 30);
    const expireDateStr = expireDate.toISOString().split('T')[0].replace(/-/g, '-');
    
    // 번역 (옵션)
    if (enableTranslation && deepLApiKey) {
        console.log('🌐 [Qoo10] 번역 시작...');
        title = await translateToJapanese(title, deepLApiKey);
        // 설명은 길 수 있으므로 앞부분만 번역 (5000자 제한)
        if (description) {
            description = await translateToJapanese(description.substring(0, 5000), deepLApiKey);
        }
    }
    
    // HTML 형식으로 설명 변환
    const htmlDescription = description
        .replace(/\n/g, '<br>')
        .replace(/#{1,3}\s?(.+)/g, '<h3>$1</h3>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    
    // 검색 키워드 생성 (일본어, 최대 10개)
    let keywords = [];
    const nameWords = (shopeeProduct.item_name || '')
        .replace(/[\[\]()]/g, '')
        .split(/\s+/)
        .filter(w => w.length > 2);
    
    // 영문 키워드를 일본어로 변환 (기본 매핑)
    const keywordTranslations = {
        'hair': 'ヘア',
        'styler': 'スタイラー',
        'wireless': 'ワイヤレス',
        'mini': 'ミニ',
        'portable': 'ポータブル',
        'cordless': 'コードレス',
        'curler': 'カーラー',
        'straightener': 'ストレートアイロン',
        'dryer': 'ドライヤー',
        'beauty': 'ビューティー',
        'makeup': 'メイク',
        'skin': 'スキン',
        'care': 'ケア',
        'cream': 'クリーム',
        'serum': '美容液',
        'mask': 'マスク',
        'lip': 'リップ',
        'eye': 'アイ',
        'bag': 'バッグ',
        'pouch': 'ポーチ',
        'wallet': '財布',
        'case': 'ケース',
        'cover': 'カバー',
        'cute': 'かわいい',
        'korea': '韓国',