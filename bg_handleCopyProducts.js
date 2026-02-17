async function handleCopyProducts(request, sendResponse) {
    try {
        const { sourceShopId, targetShopId, productIds } = request;

        // 샵 정보 가져오기
        const result = await chrome.storage.local.get(['connectedShops']);
        const shops = result.connectedShops || [];
        const sourceShop = shops.find(s => s.shop_id === sourceShopId.toString());
        const targetShop = shops.find(s => s.shop_id === targetShopId.toString());

        if (!sourceShop || !targetShop) {
            sendResponse({
                success: false,
                error: '샵을 찾을 수 없습니다.'
            });
            return;
        }

        // 소스 제품 정보 가져오기 (간단화를 위해 직접 API 호출)
        // shop에 저장된 partner_key 우선 사용
        const sourcePartnerKey = sourceShop.partner_key || await getClientSecret();
        const targetPartnerKey = targetShop.partner_key || sourcePartnerKey;
        const results = [];

        for (const productId of productIds) {
            let debugInfo = { productId: productId };
            let product = null;
            let productData = null;
            try {
                // 제품 상세 정보 가져오기
                const detailPath = '/api/v2/product/get_item_base_info';
                const detailTimestamp = Math.floor(Date.now() / 1000);

                // 환경별 API 도메인 설정
                const sourceEnvironment = sourceShop.environment || 'live';
                const sourceApiHost = sourceEnvironment === 'test'
                    ? 'https://partner.test-stable.shopeemobile.com'
                    : 'https://partner.shopeemobile.com';

                const detailSignature = await generateSignature(
                    sourceShop.partner_id,
                    sourcePartnerKey,
                    detailPath,
                    detailTimestamp,
                    sourceShop.access_token,
                    sourceShopId.toString()
                );

                const detailResponse = await fetch(`${sourceApiHost}${detailPath}?` +
                    `partner_id=${sourceShop.partner_id}` +
                    `&timestamp=${detailTimestamp}` +
                    `&access_token=${sourceShop.access_token}` +
                    `&shop_id=${sourceShopId}` +
                    `&sign=${detailSignature}` +
                    `&item_id_list=${productId}` +
                    `&need_tier_variation=true` +
                    `&need_model_list=true` +
                    `&need_price_info=true` +
                    `&need_attribute=true` +
                    `&need_video_info=true` +
                    `&need_description=true`, {
                    method: 'GET'
                });

                const detailData = await detailResponse.json();
                product = detailData.response?.item_list?.[0];
                
                // 디버그: API 응답에서 description 확인
                console.log('🔍 [Copy] API 응답에서 description 확인:', {
                    has_description: !!product?.description,
                    description_length: product?.description?.length || 0,
                    description_type: product?.description_type,
                    has_description_info: !!product?.description_info
                });

                // 디버그 정보 수집
                Object.assign(debugInfo, {
                    has_model: product?.has_model,
                    tier_variation_count: product?.tier_variation?.length || 0,
                    model_list_count: product?.model_list?.length || 0,
                    stock_info_v2: product?.stock_info_v2,
                    api_params: 'need_tier_variation=true&need_model_list=true'
                });

                console.log('🔍 [DEBUG] API Response for product:', productId);
                console.log('  - has_model:', product?.has_model);
                console.log('  - tier_variation:', product?.tier_variation);
                console.log('  - model_list length:', product?.model_list?.length);
                console.log('  - stock_info_v2:', product?.stock_info_v2);
                console.log('  - attribute_list:', product?.attribute_list ? `${product.attribute_list.length}개` : '없음');
                if (product?.attribute_list && product.attribute_list.length > 0) {
                    console.log('  - attribute_list 상세:', JSON.stringify(product.attribute_list, null, 2));
                }

                if (!product) {
                    results.push({
                        productId: productId,
                        productName: '알 수 없음',
                        success: false,
                        error: '제품 정보를 찾을 수 없습니다.',
                        message: '복사 실패',
                        debug: debugInfo
                    });
                    continue;
                }

                // has_model이 true인데 tier_variation이나 model_list가 없으면 추가 조회
                // 에러로 처리하지 않고 계속 진행
                if (product.has_model && (!product.tier_variation || product.tier_variation.length === 0 || !product.model_list || product.model_list.length === 0)) {
                    console.log('⚠️ [WARNING] Product has has_model=true but missing variation data. Attempting to fetch via get_model_list...');

                    try {
                        const modelPath = '/api/v2/product/get_model_list';
                        const modelSignature = await generateSignature(
                            sourceShop.partner_id,
                            sourcePartnerKey,
                            modelPath,
                            detailTimestamp,
                            sourceShop.access_token,
                            sourceShopId.toString()
                        );

                        const modelUrl = `${sourceApiHost}${modelPath}?` +
                            `partner_id=${sourceShop.partner_id}` +
                            `&timestamp=${detailTimestamp}` +
                            `&access_token=${sourceShop.access_token}` +
                            `&shop_id=${sourceShopId}` +
                            `&sign=${modelSignature}` +
                            `&item_id=${productId}`;

                        const modelResponse = await fetch(modelUrl);
                        const modelData = await modelResponse.json();

                        if (modelData.response && modelData.response.tier_variation && modelData.response.tier_variation.length > 0) {
                            product.tier_variation = modelData.response.tier_variation;
                            product.model_list = modelData.response.model;
                            console.log('✅ Successfully fetched missing variations via get_model_list');

                            // 디버그 정보 업데이트
                            Object.assign(debugInfo, {
                                fetched_via_model_list: true,
                                tier_variation_count: product.tier_variation.length,
                                model_list_count: product.model_list ? product.model_list.length : 0
                            });
                        } else {
                            console.warn('⚠️ get_model_list also returned empty variations.');
                        }
                    } catch (modelError) {
                        console.error('❌ Failed to fetch get_model_list:', modelError);
                    }
                }

                // 가격 정보 추출 (Fallback 로직 강화)
                let basePrice = product.price_info?.[0]?.original_price || product.price_info?.[0]?.current_price || 0;
                if (basePrice === 0) {
                    console.warn('⚠️ [WARNING] Price is 0, setting default price 100');
                    basePrice = 100; // API 최소 가격 요구사항 충족을 위한 기본값
                }

                // productData 객체 생성 (add_item API용)
                productData = {
                    targetShopId: targetShopId,
                    original_price: basePrice,
                    item_name: product.item_name,
                    item_status: 'NORMAL',
                    dimension: product.dimension,
                    weight: parseFloat(product.weight) || 0,
                    logistic_info: product.logistic_info, // 주의: 타겟 샵에 해당 물류 채널이 활성화되어 있어야 함
                    brand: product.brand,
                    item_sku: product.item_sku,
                    condition: product.condition,
                    pre_order: product.pre_order,
                    image: product.image,
                    category_id: product.category_id,
                    attribute_list: product.attribute_list || []
                };
                
                console.log('🔍 [DEBUG] productData.attribute_list:', {
                    has_attribute_list: !!productData.attribute_list,
                    attribute_count: productData.attribute_list?.length || 0,
                    attribute_list: productData.attribute_list
                });

                // Description 처리 (Extended vs Normal)
                if (product.description_type === 'extended' && product.description_info) {
                    productData.description_type = 'extended';
                    productData.description_info = product.description_info;
                } else {
                    productData.description_type = 'normal';
                    productData.description = product.description || '';
                }

                // 옵션(Model) 처리
                if (product.has_model && product.tier_variation && product.tier_variation.length > 0) {
                    productData.tier_variation = product.tier_variation;

                    // model_list가 있으면 사용, 없으면 빈 배열
                    const models = product.model_list || [];

                    productData.model = models.map(model => {
                        // Stock Info 추출 (V2 우선, 없으면 V1)
                        let sourceStock = [];
                        if (model.stock_info_v2 && model.stock_info_v2.seller_stock) {
                            sourceStock = model.stock_info_v2.seller_stock;
                        } else if (model.stock_info) {
                            sourceStock = model.stock_info;
                        }

                        const sellerStock = sourceStock.map(s => ({
                            location_id: s.location_id || s.stock_location_id || "",
                            stock: s.stock || 0
                        }));

                        // 만약 재고 정보가 없다면 기본값 추가 (최소 1개)
                        if (sellerStock.length === 0) {
                            // model.stock이 있으면 그것을 사용 (구버전 API 호환)
                            const stockQty = model.stock || 0;
                            sellerStock.push({ location_id: "", stock: stockQty });
                        }

                        let modelPrice = model.price_info?.[0]?.original_price || model.price_info?.[0]?.current_price || basePrice;
                        if (modelPrice === 0) modelPrice = 100;

                        return {
                            tier_index: model.tier_index,
                            original_price: modelPrice,
                            model_sku: model.model_sku,
                            seller_stock: sellerStock
                        };
                    });

                    console.log('🔍 [DEBUG] Constructed Tier Variation:', JSON.stringify(productData.tier_variation, null, 2));
                    console.log('🔍 [DEBUG] Constructed Model List:', JSON.stringify(productData.model, null, 2));

                    // Variation 제품이어도 top-level seller_stock이 필요한 경우가 있음 (API 요구사항)
                    // 첫 번째 모델의 재고 정보를 기본값으로 설정
                    if (productData.model.length > 0) {
                        productData.seller_stock = productData.model[0].seller_stock;
                    } else {
                        productData.seller_stock = [{ location_id: "", stock: 0 }];
                    }
                } else {
                    // 단일 상품 재고 처리
                    let sourceStock = [];
                    if (product.stock_info_v2 && product.stock_info_v2.seller_stock) {
                        sourceStock = product.stock_info_v2.seller_stock;
                    } else if (product.stock_info) {
                        sourceStock = product.stock_info;
                    }

                    let sellerStock = [];
                    if (sourceStock && sourceStock.length > 0) {
                        sellerStock = sourceStock.map(s => ({
                            location_id: s.location_id || s.stock_location_id || "",
                            stock: s.stock || 0
                        }));
                    }

                    // 재고 정보가 없는 경우 기본값 설정
                    if (sellerStock.length === 0) {
                        // product.stock이 있으면 그것을 사용
                        const stockQty = product.stock || 0;
                        sellerStock.push({ location_id: "", stock: stockQty });
                    }

                    productData.seller_stock = sellerStock;
                }

                // 제품 생성 API 호출 (Retry Logic for Token Refresh)
                const addPath = '/api/v2/product/add_item';
                const addTimestamp = Math.floor(Date.now() / 1000);

                // 환경별 API 도메인 설정
                const targetEnvironment = targetShop.environment || 'live';
                const targetApiHost = targetEnvironment === 'test'
                    ? 'https://partner.test-stable.shopeemobile.com'
                    : 'https://partner.shopeemobile.com';

                let retryCount = 0;
                let addSuccess = false;
                let addData = null;

                while (retryCount < 2 && !addSuccess) {
                    try {
                        const addSignature = await generateSignature(
                            targetShop.partner_id,
                            targetPartnerKey,
                            addPath,
                            addTimestamp,
                            targetShop.access_token,
                            targetShopId.toString()
                        );

                        const addResponse = await fetch(`${targetApiHost}${addPath}?` +
                            `partner_id=${targetShop.partner_id}` +
                            `&timestamp=${addTimestamp}` +
                            `&access_token=${targetShop.access_token}` +
                            `&shop_id=${targetShopId}` +
                            `&sign=${addSignature}`, {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json'
                            },
                            body: JSON.stringify(productData)
                        });

                        addData = await addResponse.json();

                        // 토큰 만료 체크 및 갱신
                        // 토큰 만료 체크 및 갱신
                        const errorMsg = addData.message || addData.error_msg || "";
                        if (addData.error === "error_auth" ||
                            errorMsg.includes("Invalid access_token") ||
                            errorMsg.includes("error_auth")) {

                            console.log(`🔄 [Auto-Refresh] Token expired for target shop ${targetShopId}. Attempting refresh... (Attempt ${retryCount + 1})`);
                            debugInfo.refresh_attempted = true;

                            try {
                                const refreshResult = await handleRefreshToken({
                                    shopId: targetShopId,
                                    partnerId: targetShop.partner_id,
                                    partnerKey: targetPartnerKey,
                                    refreshToken: targetShop.refresh_token,
                                    environment: targetEnvironment,
                                    mainAccountId: targetShop.main_account_id
                                });

                                debugInfo.refresh_result = refreshResult;

                                if (refreshResult && refreshResult.success) {
                                    console.log('✅ [Auto-Refresh] Token refreshed successfully. Updating targetShop and retrying...');
                                    // 메모리 상의 targetShop 토큰 업데이트
                                    targetShop.access_token = refreshResult.access_token;
                                    targetShop.refresh_token = refreshResult.refresh_token; // Refresh token might also rotate
                                    retryCount++;
                                    debugInfo.retry_count = retryCount;
                                    continue; // Retry the loop
                                } else {
                                    console.error('❌ [Auto-Refresh] Failed to refresh token:', refreshResult);
                                    // Refresh failed, break loop and treat as normal error
                                    break;
                                }
                            } catch (refreshError) {
                                console.error('❌ [Auto-Refresh] Exception during token refresh:', refreshError);
                                debugInfo.refresh_exception = refreshError.message;
                                break;
                            }
                        }

                        // 성공 또는 다른 에러인 경우
                        addSuccess = true; // Loop exit (even if API returned other error, we don't retry)

                    } catch (networkError) {
                        console.error('Exception during add_item:', networkError);
                        debugInfo.retry_error = networkError.message;
                        debugInfo.last_exception = networkError.toString();
                        // Network error could be retried, but for now let's just break
                        break;
                    }
                }

                if (addData && addData.response && addData.response.item_id) {
                    results.push({
                        productId: product.item_id,
                        productName: product.item_name,
                        success: true,
                        newItemId: addData.response.item_id,
                        message: '복사 성공',
                        debug: debugInfo
                    });
                } else {
                    const errorMsg = addData
                        ? (addData.error_msg || addData.message || JSON.stringify(addData))
                        : (debugInfo.last_exception || "Unknown Error (Check logs)");

                    debugInfo.api_error = errorMsg;

                    // CBSC 에러 감지 시 예외 발생시켜 catch 블록으로 이동
                    if (errorMsg && errorMsg.includes("CBSC shop")) {
                        throw new Error(errorMsg);
                    }

                    // 이미지 설명 권한 에러 시 텍스트만으로 재시도
                    console.log('🔍 errorMsg 확인:', errorMsg);
                    console.log('🔍 addData 전체:', JSON.stringify(addData, null, 2));
                    const isImageDescError = errorMsg && (
                        errorMsg.includes('not in the whitelist to add images in description') ||
                        errorMsg.includes('can only upload plain text') ||
                        (typeof errorMsg === 'string' && errorMsg.toLowerCase().includes('image') && errorMsg.toLowerCase().includes('description'))
                    );
                    if (isImageDescError) {
                        console.log(`🔄 [${product.item_name}] 이미지 설명 권한 없음 - 텍스트만으로 재시도`);
                        console.log('🔍 product 객체 확인:', JSON.stringify({
                            has_description: !!product.description,
                            description_length: product.description?.length || 0,
                            description_preview: product.description?.substring(0, 100) || 'EMPTY',
                            has_description_info: !!product.description_info,
                            description_type: product.description_type
                        }, null, 2));
                        console.log('🔍 productData 확인:', JSON.stringify({
                            has_description: !!productData.description,
                            description_length: productData.description?.length || 0,
                            description_type: productData.description_type,
                            has_description_info: !!productData.description_info
                        }, null, 2));
                        
                        // description을 텍스트만으로 변경
                        // 우선순위: 1) product.description (원본) 2) extended에서 추출 3) 기본값
                        let textOnly = '';
                        
                        // 1. 원본 description 확인
                        if (product.description && product.description.length >= 20) {
                            textOnly = product.description;
                            console.log('🔍 원본 description 사용:', textOnly.substring(0, 50) + '...');
                        }
                        
                        // 2. extended_description에서 텍스트 추출 시도
                        if (!textOnly && productData.description_info && productData.description_info.field_list) {
                            const extractedText = productData.description_info.field_list
                                .filter(field => field.field_type === 'text')
                                .map(field => field.text)
                                .join('\n');
                            if (extractedText && extractedText.length >= 20) {
                                textOnly = extractedText;
                                console.log('🔍 extended에서 추출:', textOnly.substring(0, 50) + '...');
                            }
                        }
                        
                        // 3. 최소 길이 보장 (20자 이상)
                        if (!textOnly || textOnly.length < 20) {
                            textOnly = 'High quality authentic product from Korea. Fast and reliable shipping with tracking. 100% satisfaction guaranteed.';
                            console.log('🔍 기본 description 사용');
                        }
                        
                        // 모든 extended 관련 필드 제거
                        productData.description_type = 'normal';
                        productData.description = textOnly;
                        delete productData.description_info;
                        delete productData.extended_description;
                        
                        console.log('🔍 재시도 productData:', JSON.stringify({
                            description_type: productData.description_type,
                            description: productData.description?.substring(0, 100),
                            has_description_info: !!productData.description_info,
                            has_extended_description: !!productData.extended_description
                        }, null, 2));
                        
                        // 재시도
                        try {
                            const retryTimestamp = Math.floor(Date.now() / 1000);
                            const retrySignature = await generateSignature(
                                targetShop.partner_id,
                                targetPartnerKey,
                                addPath,
                                retryTimestamp,
                                targetShop.access_token,
                                targetShopId.toString()
                            );
                            
                            const retryResponse = await fetch(`${targetApiHost}${addPath}?` +
                                `partner_id=${targetShop.partner_id}` +
                                `&timestamp=${retryTimestamp}` +
                                `&access_token=${targetShop.access_token}` +
                                `&shop_id=${targetShopId}` +
                                `&sign=${retrySignature}`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify(productData)
                            });
                            
                            const retryData = await retryResponse.json();
                            console.log('🔍 재시도 응답:', JSON.stringify(retryData, null, 2));
                            
                            if (retryData && retryData.response && retryData.response.item_id) {
                                console.log(`✅ [${product.item_name}] 텍스트 설명으로 복사 성공`);
                                results.push({
                                    productId: product.item_id,
                                    productName: product.item_name,
                                    success: true,
                                    newItemId: retryData.response.item_id,
                                    message: '복사 성공 (텍스트 설명)',
                                    debug: debugInfo
                                });
                                continue; // 다음 상품으로
                            } else {
                                const retryErrorMsg = retryData
                                    ? (retryData.error_msg || retryData.message || JSON.stringify(retryData))
                                    : 'Unknown retry error';
                                console.error(`❌ [${product.item_name}] 재시도 실패:`, retryErrorMsg);
                                debugInfo.retry_error = retryErrorMsg;
                                
                                // CBSC 에러인 경우 CBSC 로직으로 이동
                                if (retryErrorMsg && retryErrorMsg.includes('CBSC shop')) {
                                    console.log('🔍 CBSC 에러로 throw 실행 직전:', retryErrorMsg);
                                    throw new Error(retryErrorMsg);
                                }
                            }
                        } catch (retryError) {
                            console.error(`❌ [${product.item_name}] 재시도 예외 발생:`, retryError);
                            debugInfo.retry_exception = retryError.message;
                            
                            // CBSC 에러인 경우 바깥쪽 catch로 전달
                            if (retryError.message && retryError.message.includes('CBSC shop')) {
                                console.log('🔍 재시도 catch에서 CBSC 에러 재throw');
                                throw retryError; // 바깥쪽 catch로 전달
                            }
                        }
                    }

                    results.push({
                        productId: product.item_id,
                        productName: product.item_name,
                        success: false,
                        error: addData ? (addData.error_msg || addData) : errorMsg,
                        message: '복사 실패',
                        debug: debugInfo
                    });
                }
            } catch (error) {
                // CBSC 샵 에러 처리 (Global Product API 사용 필요)
                console.log('🔍 catch 블록 진입:', JSON.stringify({
                    error_message: error.message,
                    includes_cbsc: error.message?.includes("CBSC shop"),
                    error_type: error.constructor.name,
                    product_id: productId,
                    product_name: product?.item_name || '알 수 없음',
                    error_stack: error.stack?.substring(0, 200)
                }, null, 2));
                if (error.message && error.message.includes("CBSC shop")) {
                    console.log(`CBSC 샵 감지: ${targetShopId}. Global Product API로 전환합니다.`);
                    debugInfo.cbsc_retry = true;

                    try {
                        // Merchant ID 확인
                        const result = await chrome.storage.local.get(['connectedShops']);
                        const shops = result.connectedShops || [];
                        const targetShop = shops.find(s => s.shop_id === targetShopId.toString());

                        if (!targetShop) {
                            throw new Error("대상 샵 정보를 찾을 수 없습니다.");
                        }

                        if (!targetShop.merchant_id) {
                            console.log("Merchant ID 없음. 토큰 갱신을 통해 조회 시도...");
                            try {
                                const cbscPartnerKey = targetShop.partner_key || await getClientSecret();

                                // 1. 토큰 갱신 시도 (Merchant ID 포함 가능성 높음)
                                const refreshResult = await handleRefreshToken({
                                    shopId: targetShopId,
                                    partnerId: targetShop.partner_id,
                                    partnerKey: cbscPartnerKey,
                                    refreshToken: targetShop.refresh_token,
                                    environment: targetShop.environment,
                                    mainAccountId: targetShop.main_account_id
                                });

                                if (refreshResult && refreshResult.success && refreshResult.merchant_id) {
                                    console.log("Merchant ID 조회 성공 (Refresh):", refreshResult.merchant_id);
                                    targetShop.merchant_id = refreshResult.merchant_id;
                                    targetShop.access_token = refreshResult.access_token;
                                    // Storage is already updated by handleRefreshToken
                                } else {
                                    // 2. get_shop_info 시도 (Fallback)
                                    console.log("Refresh로 ID 못찾음. get_shop_info 시도...");
                                    const shopInfoData = await getShopInfo(
                                        targetShopId,
                                        targetShop.partner_id,
                                        cbscPartnerKey,
                                        targetShop.access_token,
                                        targetShop.environment
                                    );

                                    if (shopInfoData && shopInfoData.merchant_id) {
                                        console.log("Merchant ID 조회 성공 (get_shop_info):", shopInfoData.merchant_id);
                                        targetShop.merchant_id = shopInfoData.merchant_id;

                                        // 스토리지 업데이트
                                        const result = await chrome.storage.local.get(['connectedShops']);
                                        const shops = result.connectedShops || [];
                                        const shopIndex = shops.findIndex(s => s.shop_id === targetShopId.toString());
                                        if (shopIndex !== -1) {
                                            shops[shopIndex].merchant_id = targetShop.merchant_id;
                                            await chrome.storage.local.set({ connectedShops: shops });
                                        }
                                    } else {
                                        const debugMsg = `Refresh: ${JSON.stringify(refreshResult)}, Info: ${JSON.stringify(shopInfoData)}`;
                                        throw new Error(`CBSC 샵은 Merchant ID가 필요합니다. (자동 조회 실패) 상세: ${debugMsg}`);
                                    }
                                }
                            } catch (fetchError) {
                                console.error("Merchant ID 조회 중 에러:", fetchError);
                                throw new Error(`CBSC 샵은 Merchant ID가 필요합니다. 샵을 다시 연결해주세요. (상세: ${fetchError.message})`);
                            }
                        }

                        // Global Product 추가 시도
                        console.log(`🌐 [Copy] Starting Global Product copy for item ${productId}: "${product.item_name}"`);
                        console.log(`🌐 [Copy] Category ID: ${productData.category_id}, Target Shop ID: ${productData.targetShopId}`);
                        
                        // 디버그: product와 productData의 description 확인
                        console.log('🔍 [CBSC] product.description:', product?.description ? product.description.substring(0, 100) + (product.description.length > 100 ? '...' : '') : '없음');
                        console.log('🔍 [CBSC] productData.description:', productData?.description ? productData.description.substring(0, 100) + (productData.description.length > 100 ? '...' : '') : '없음');
                        console.log('🔍 [CBSC] product.description_type:', product?.description_type);
                        console.log('🔍 [CBSC] productData.description_type:', productData?.description_type);
                        
                        // CBSC 로직에서도 이미지 설명 문제 방지: description을 텍스트만으로 정리
                        if (productData.description_type === 'extended' && productData.description_info) {
                            console.log('🔍 [CBSC] Extended description 감지 - 텍스트만으로 변환');
                            
                            // 우선순위: 1) product.description (원본) 2) productData.description 3) extended에서 추출 4) 기본값
                            let textOnly = '';
                            
                            // 1. 원본 product.description 확인 (길이 제한 없음)
                            if (product.description && product.description.trim().length > 0) {
                                textOnly = product.description.trim();
                                console.log('🔍 [CBSC] 원본 product.description 사용:', textOnly.substring(0, 100) + (textOnly.length > 100 ? '...' : ''));
                            }
                            
                            // 2. productData.description 확인 (원본이 없을 때)
                            if (!textOnly && productData.description && productData.description.trim().length > 0) {
                                textOnly = productData.description.trim();
                                console.log('🔍 [CBSC] productData.description 사용:', textOnly.substring(0, 100) + (textOnly.length > 100 ? '...' : ''));
                            }
                            
                            // 3. extended_description에서 텍스트 추출 시도
                            if (!textOnly) {
                                // extended_description.field_list 또는 description_info.field_list 확인
                                const fieldList = productData.description_info?.extended_description?.field_list || productData.description_info?.field_list;
                                if (fieldList) {
                                    const extractedText = fieldList
                                        .filter(field => field.field_type === 'text')
                                        .map(field => field.text)
                                        .join('\n');
                                    if (extractedText && extractedText.trim().length > 0) {
                                        textOnly = extractedText.trim();
                                        console.log('🔍 [CBSC] extended에서 추출:', textOnly.substring(0, 100) + (textOnly.length > 100 ? '...' : ''));
                                    }
                                }
                            }
                            
                            // 4. 최소 길이 보장 (모든 소스에서 가져올 수 없을 때만 기본값 사용)
                            if (!textOnly || textOnly.length < 20) {
                                textOnly = 'High quality authentic product from Korea. Fast and reliable shipping with tracking. 100% satisfaction guaranteed.';
                                console.log('🔍 [CBSC] 기본 description 사용 (원본 description 없음)');
                            }
                            
                            // 모든 extended 관련 필드 제거
                            productData.description_type = 'normal';
                            productData.description = textOnly;
                            delete productData.description_info;
                            delete productData.extended_description;
                            
                            console.log('🔍 [CBSC] Description 정리 완료:', {
                                description_type: productData.description_type,
                                description_length: productData.description?.length || 0
                            });
                        }
                        
                        const globalPartnerKey = targetShop.partner_key || await getClientSecret();
                        const globalAddData = await addGlobalItem(
                            productData,
                            targetShop.merchant_id,
                            targetShop.partner_id,
                            globalPartnerKey,
                            targetShop.access_token,
                            targetShop.environment
                        );

                        console.log(`🌐 [Copy] Global Product add result for item ${productId}:`, {
                            success: !!(globalAddData.response && globalAddData.response.global_item_id),
                            hasError: !!globalAddData.error,
                            errorMessage: globalAddData.error_msg || globalAddData.message,
                            globalItemId: globalAddData.response?.global_item_id
                        });

                        if (globalAddData.response && globalAddData.response.global_item_id) {
                            // 성공
                            results.push({
                                productId: product.item_id,
                                productName: product.item_name,
                                success: true,
                                newItemId: globalAddData.response.global_item_id, // Global Item ID
                                message: 'Global Product 복사 성공 (CBSC)',
                                debug: { ...debugInfo, global_response: globalAddData }
                            });

                            // [NEW] 옵션 강제 생성 (init_tier_variation)
                            if (productData.tier_variation && productData.tier_variation.length > 0) {
                                console.log('📦 [initTierVariation] 옵션 생성 시도...', productData.tier_variation);
                                try {
                                    const initResult = await initTierVariation(
                                        globalAddData.response.global_item_id,
                                        productData,
                                        targetShop.merchant_id,
                                        targetShop.partner_id,
                                        globalPartnerKey,
                                        targetShop.access_token,
                                        targetShop.environment
                                    );

                                    if (initResult.success) {
                                        console.log('✅ [initTierVariation] 옵션 생성 성공');
                                        results[results.length - 1].message += ' + 옵션 생성 완료';
                                    } else {
                                        console.warn('⚠️ [initTierVariation] 옵션 생성 실패:', initResult.error);
                                        results[results.length - 1].warning = '옵션 생성 실패: ' + initResult.error;
                                        results[results.length - 1].debug.init_tier_error = initResult;

                                        // 옵션 생성 실패 시 에러로 처리할지 여부 결정 (일단은 성공으로 두고 경고만)
                                    }
                                } catch (initError) {
                                    console.error('❌ [initTierVariation] Exception:', initError);
                                    results[results.length - 1].debug.init_tier_exception = initError.message;
                                }
                            }
                        } else {
                            // 실패
                            console.error(`❌ [Copy] Global Product 추가 실패 for item ${productId}`);
                            console.error('❌ [Copy] Error details:', JSON.stringify(globalAddData, null, 2));
                            
                            const errorMsg = globalAddData.error_msg || globalAddData.message || JSON.stringify(globalAddData);
                            
                            // retry 로직이 실행되었는지 확인
                            if (globalAddData.error && globalAddData.message && globalAddData.message.includes('Attribute') && globalAddData.message.includes('mandatory')) {
                                console.error(`❌ [Copy] Retry logic was executed but still failed. Final error: ${errorMsg}`);
                            }
                            
                            throw new Error(`Global Product 추가 실패: ${errorMsg}`);
                        }

                    } catch (globalError) {
                        debugInfo.global_exception = globalError.message;
                        results.push({
                            productId: productId,
                            productName: product.item_name || '알 수 없음',
                            success: false,
                            error: globalError.message,
                            message: 'CBSC 복사 실패',
                            debug: debugInfo
                        });
                    }
                } else {
                    // 일반 에러
                    debugInfo.exception = error.message;
                    debugInfo.stack = error.stack;
                    results.push({
                        productId: productId,
                        productName: '알 수 없음',
                        success: false,
                        error: error.message,
                        message: '복사 실패',
                        debug: debugInfo
                    });
                }
            }
        }

        sendResponse({
            success: true,
            results: results,
            total: productIds.length,
            successCount: results.filter(r => r.success).length,
            failCount: results.filter(r => !r.success).length
        });
    } catch (error) {
        sendResponse({
            success: false,
            error: error.message