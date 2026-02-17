async function registerQoo10Product(productData, shopConfig) {
    const apiUrl = 'https://api.qoo10.jp/GMKT.INC.Front.QAPIService/ebayjapan.qapi/ItemsBasic.SetNewGoods';

    // 셀러센터 탭 체크 (추가 정보 업데이트를 위해 필요)
    const sellerCenterTabs = await chrome.tabs.query({ url: '*://qsm.qoo10.jp/*' });
    if (sellerCenterTabs.length === 0) {
        throw new Error('Qoo10 셀러센터 탭이 열려있지 않습니다. 셀러센터(qsm.qoo10.jp)를 열고 로그인한 후 다시 시도해주세요.');
    }
    
    // 셀러센터 로그인 여부 확인 (쿠키로 체크)
    const cookies = await chrome.cookies.getAll({ url: 'https://qsm.qoo10.jp' });
    const loginCookie = cookies.find(c => c.name === 'qsm_cust_no' && c.value);
    if (!loginCookie) {
        throw new Error('Qoo10 셀러센터에 로그인되어 있지 않습니다. 셀러센터(qsm.qoo10.jp)에 로그인한 후 다시 시도해주세요.');
    }
    
    console.log('✅ [Qoo10] 셀러센터 탭 확인됨:', sellerCenterTabs[0].id);
    console.log('✅ [Qoo10] 셀러센터 로그인 확인됨');

    try {
        const params = new URLSearchParams();
        params.append('v', '1.0');
        params.append('returnType', 'json');
        params.append('key', shopConfig.certKey);
        
        // 카테고리
        params.append('SecondSubCat', productData.categoryCode || '300000117');
        
        // 상품 기본 정보
        params.append('ItemTitle', productData.title || '');
        params.append('PromotionName', (productData.title || '').substring(0, 20));
        
        // 디버그: productData 확인
        console.log('🔍 [Qoo10] productData.modelList:', productData.modelList);
        console.log('🔍 [Qoo10] productData.modelList length:', productData.modelList?.length);
        console.log('🔍 [Qoo10] productData.item_id:', productData.item_id);
        console.log('🔍 [Qoo10] productData 전체:', JSON.stringify({
            title: productData.title,
            item_id: productData.item_id,
            modelList: productData.modelList,
            modelListLength: productData.modelList?.length
        }, null, 2));
        
        // SellerCode 생성 - 옵션 SKU들 포함 (100자 제한, 중복 제거, 띄어쓰기 구분)
        let sellerCode = 'SHOPEE_' + (productData.item_id || Date.now());
        
        console.log('🔍 [Qoo10] SellerCode 생성 시작, modelList:', productData.modelList?.length);
        
        console.log('🔍 [TEST] modelList 존재:', !!productData.modelList);
        console.log('🔍 [TEST] modelList 타입:', typeof productData.modelList);
        console.log('🔍 [TEST] modelList 내용:', JSON.stringify(productData.modelList?.slice(0, 1)));
        
        if (productData.modelList && productData.modelList.length > 0) {
            // 중복 제거한 SKU 목록
            const allSkus = productData.modelList
                .map(m => m.model_sku)
                .filter(sku => sku && sku.trim());
            
            console.log('🔍 [Qoo10] 추출된 SKU들:', allSkus);
            
            const uniqueSkus = [...new Set(allSkus)];
            
            console.log('🔍 [Qoo10] 중복 제거 후 SKU들:', uniqueSkus);
            
            if (uniqueSkus.length > 0) {
                // 100자 제한에 맞춰서 SKU 추가 (띄어쓰기로 구분)
                let result = '';
                for (const sku of uniqueSkus) {
                    const newResult = result ? result + ' ' + sku : sku;
                    if (newResult.length <= 100) {
                        result = newResult;
                    } else {
                        break;
                    }
                }
                if (result) {
                    sellerCode = result;
                    console.log('✅ [Qoo10] SKU로 SellerCode 생성:', sellerCode);
                }
            }
        }
        
        console.log('📋 [Qoo10] SellerCode:', sellerCode, '(' + sellerCode.length + '자)');
        params.append('SellerCode', sellerCode);
        
        // 브랜드 설정 (재시도 시 productData.brandNo 사용, 아니면 0)
        const brandNo = productData.brandNo || '0';
        params.append('BrandNo', brandNo);
        console.log('🏷️ [Qoo10] 브랜드 설정:', brandNo);
        
        // 가격/재고
        params.append('ItemPrice', String(Math.round(productData.price) || 1000));
        params.append('RetailPrice', String(Math.round(productData.price) || 1000));
        params.append('ItemQty', String(productData.stock || 100));
        
        // 대표 이미지
        if (productData.mainImage) {
            params.append('StandardImage', productData.mainImage);
        }
        
        // 추가 이미지 (최대 9개, $$ 구분자 사용)
        if (productData.additionalImages && productData.additionalImages.length > 0) {
            const additionalImgs = productData.additionalImages.slice(0, 9);
            params.append('ImageOtherUrl', additionalImgs.join('$$'));
            console.log('📷 [Qoo10] 추가 이미지 개수:', additionalImgs.length);
            console.log('📷 [Qoo10] 추가 이미지 URL들:', additionalImgs);
        }
        
        // 상품 설명 (항상 추가)
        const itemDescription = productData.description || '<p>韓国から直送！高品質な商品をお届けします。</p>';
        params.append('ItemDescription', itemDescription);
        console.log('📝 [Qoo10] ItemDescription 설정:', itemDescription.substring(0, 50));
        
        // 옵션 설정 (ItemType 파라미터)
        if (productData.itemType) {
            params.append('ItemType', productData.itemType);
            console.log('🎨 [Qoo10] ItemType 설정:', productData.itemType.substring(0, 100));
        }
        
        // VideoURL 설정 (동영상이 있는 경우)
        if (productData.videoUrl) {
            params.append('VideoURL', productData.videoUrl);
            console.log('🎬 [Qoo10] VideoURL 설정:', productData.videoUrl);
        }
        
        // ⚠️ 원산지/키워드/무게 - API가 무시하므로 제거
        // 셀러센터에서 수동 설정 필요:
        // - 원산지: 해외 > South Korea
        // - 키워드: 수동 입력
        // - 무게: 수동 입력
        
        // 배송 (무게 기반 배송비 코드 자동 설정 - shopConfig의 shippingCodes 사용)
        const shippingNo = getQoo10ShippingNo(productData.weight || '0.5', shopConfig);
        params.append('ShippingNo', shippingNo);
        params.append('AvailableDateType', '0');
        params.append('AvailableDateValue', '3');
        console.log('📦 [Qoo10] 배송비 코드:', productData.weight, 'kg ->', shippingNo);
        
        // 판매 종료일
        params.append('ExpireDate', productData.expireDate || '2055-12-31');
        
        // 성인 상품 여부
        params.append('AdultYN', 'N');
        
        // 옵션
        params.append('OptionType', 'N');
        
        console.log('📤 [Qoo10] 전송 파라미터:', {
            title: productData.title,
            price: productData.price,
            stock: productData.stock,
            category: productData.categoryCode,
            mainImage: productData.mainImage?.substring(0, 80),
            additionalImagesCount: productData.additionalImages?.length || 0,
            descriptionLength: productData.description?.length || 0
        });
        
        console.log('🔍 [Qoo10] 옵션 데이터 확인:', {
            ItemType: productData.itemType
        });
        
        // fetch 호출 직전에 추가
        const paramsObj = {};
        for (const [key, value] of params.entries()) {
            paramsObj[key] = value;
        }
        console.log('📋 [Qoo10] API 전송 전체 파라미터:', JSON.stringify(paramsObj, null, 2));
        
        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'QAPIVersion': '1.0',
                'GiosisCertificationKey': shopConfig.certKey
            },
            body: params.toString()
        });
        
        const responseText = await response.text();
        console.log('📥 [Qoo10] API 응답 (raw):', responseText);
        
        let result;
        try {
            result = JSON.parse(responseText);
        } catch (e) {
            console.error('❌ [Qoo10] JSON 파싱 실패:', responseText);
            throw new Error('API 응답 파싱 실패: ' + responseText.substring(0, 200));
        }
        
        console.log('📥 [Qoo10] API 응답 (parsed):', result);
        
        // QA 브랜드 에러 시 해당 브랜드로 재시도
        if (result.ResultCode === -10101 && result.ResultMsg && result.ResultMsg.includes('QA brand exists')) {
            const brandMatch = result.ResultMsg.match(/Upload failed: \[([^\]]+)\]/);
            if (brandMatch && !productData._brandRetried) {
                const detectedBrand = brandMatch[1];
                console.log('🔍 [Qoo10] QA 브랜드 감지, 재시도:', detectedBrand);
                
                try {
                    // 브랜드 검색
                    const brandSearchParams = new URLSearchParams();
                    brandSearchParams.append('v', '1.0');
                    brandSearchParams.append('returnType', 'json');
                    brandSearchParams.append('key', shopConfig.certKey);
                    brandSearchParams.append('keyword', detectedBrand);
                    
                    const brandResponse = await fetch('https://api.qoo10.jp/GMKT.INC.Front.QAPIService/ebayjapan.qapi/CommonInfoLookup.SearchBrand', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: brandSearchParams.toString()
                    });
                    
                    const brandResult = await brandResponse.json();
                    
                    if (brandResult.ResultObject && brandResult.ResultObject.length > 0) {
                        console.log('🔍 [Qoo10] 브랜드 검색 결과:', JSON.stringify(brandResult.ResultObject[0]));
                        const newBrandNo = String(brandResult.ResultObject[0].M_B_NO).replace(/_/g, '');
                        console.log('✅ [Qoo10] QA 브랜드 번호 찾음:', detectedBrand, '->', newBrandNo);
                        
                        productData.brandNo = newBrandNo;
                        productData._brandRetried = true;
                        productData._isQABrand = true;  // QA 브랜드 플래그
                        
                        return await registerQoo10Product(productData, shopConfig);
                    }
                } catch (brandError) {
                    console.log('⚠️ [Qoo10] QA 브랜드 조회 실패:', brandError);
                }
            }
        }
        
        if (result.ResultCode === 0 || result.ResultCode === '0') {
            const itemId = result.ResultObject?.GdNo || result.ResultObject?.ItemCode || 'unknown';
            console.log('✅ [Qoo10] 상품 등록 성공! 상품코드:', itemId);
            
            // 상품 등록 성공 후 추가 정보 업데이트 (동영상, 무게, 원산지, 키워드)
            if (result.ResultObject?.GdNo) {
                const gdNo = result.ResultObject.GdNo;
                
                // QA 브랜드 상품은 추가 정보 업데이트 스킵
                if (productData._isQABrand) {
                    console.log('⚠️ [Qoo10] QA 브랜드 상품 - 추가 정보 업데이트 스킵');
                    return {
                        success: true,
                        gdNo: gdNo,
                        message: '상품 등록 성공',
                        warning: 'QA 브랜드 상품입니다. 무게, 원산지, 검색 키워드는 브랜드 승인 후 셀러센터에서 수동으로 설정해주세요.',
                        isQABrand: true
                    };
                }
                
                // 노브랜드 상품은 추가 정보 업데이트 진행
                try {
                    // 셀러센터 탭 찾기
                    const tabs = await chrome.tabs.query({ url: '*://qsm.qoo10.jp/*' });
                    
                    if (tabs.length > 0) {
                        console.log('🔧 [Qoo10] 추가 정보 업데이트 시작...');
                        
                        // 추가 이미지들을 Qoo10 서버에 업로드
                        const additionalImages = productData.additionalImages || [];
                        const uploadedImages = [];
                        if (additionalImages.length > 0) {
                            console.log(`📤 [Qoo10] ${additionalImages.length}개 추가 이미지 업로드 시작...`);
                            for (let i = 0; i < additionalImages.length; i++) {
                                const imageUrl = additionalImages[i];
                                const uploadedUrl = await uploadImageToQoo10(imageUrl, tabs[0].id);
                                if (uploadedUrl) {
                                    uploadedImages.push(uploadedUrl);
                                    console.log(`✅ [Qoo10] 이미지 ${i + 1}/${additionalImages.length} 업로드 완료`);
                                } else {
                                    console.warn(`⚠️ [Qoo10] 이미지 ${i + 1}/${additionalImages.length} 업로드 실패`);
                                }
                            }
                            console.log(`📤 [Qoo10] 총 ${uploadedImages.length}개 이미지 업로드 완료`);
                        }
                        
                        const updateResult = await chrome.scripting.executeScript({
                            target: { tabId: tabs[0].id },
                            func: async (gdNo, videoUrl, weight, keywords, uploadedImages) => {
                                try {
                                    // 1. 상품 정보 가져오기
                                    const infoRes = await fetch('https://qsm.qoo10.jp/GMKT.INC.Gsm.Web/swe_NewGoodsBizService.asmx/GetProductManagementDetailInfo', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        credentials: 'include',
                                        body: JSON.stringify({ gd_no: gdNo })
                                    });
                                    const data = await infoRes.json();
                                    
                                    if (!data.d) return { success: false, error: '상품 정보 없음' };
                                    
                                    const p = data.d;
                                    
                                    // 2. 기본 필드 수정
                                    p.goods_code = "";
                                    p.gd_no = gdNo;
                                    
                                    // 추가 이미지 설정
                                    if (uploadedImages && uploadedImages.length > 0) {
                                        // 기존 이미지와 새 이미지 합치기
                                        const existingImages = p.multi_img_list ? p.multi_img_list.split('||').filter(img => img.trim()) : [];
                                        const allImages = [...existingImages, ...uploadedImages];
                                        
                                        // multi_img_list: 이미지 URL들을 ||로 연결
                                        p.multi_img_list = allImages.join('||') + '||';
                                        
                                        // multi_img_idx: 순번을 00||01||02||... 형태로 생성
                                        const indices = allImages.map((_, idx) => String(idx).padStart(2, '0'));
                                        p.multi_img_idx = indices.join('||') + '||';
                                        
                                        // multi_img_update_yn: Y로 설정
                                        p.multi_img_update_yn = "Y";
                                        
                                        console.log('📷 [Qoo10] 추가 이미지 설정:', {
                                            count: allImages.length,
                                            multi_img_list: p.multi_img_list.substring(0, 100) + '...',
                                            multi_img_idx: p.multi_img_idx
                                        });
                                    } else {
                                        p.multi_img_update_yn = "N";
                                    }
                                    
                                    // 동영상 URL
                                    if (videoUrl) {
                                        p.VideoUrl = videoUrl;
                                    }
                                    
                                    // 검색 키워드
                                    if (keywords) {
                                        p.search_keyword = keywords;
                                    }
                                    
                                    // 원산지, 무게 설정 (null 체크)
                                    if (!p.goodsAdditionOptionDatas) {
                                        p.goodsAdditionOptionDatas = {};
                                    }
                                    p.goodsAdditionOptionDatas.GdKind1 = "10";
                                    p.goodsAdditionOptionDatas.Origin = "F";
                                    p.goodsAdditionOptionDatas.Origstringext = "KR";
                                    p.goodsAdditionOptionDatas.goodsWeight = String(weight || "0.5");
                                    
                                    // deliveryDatas 수정 (null 값 처리)
                                    p.deliveryDatas = {
                                        DeliveryBundleNo: String(p.deliveryDatas?.DeliveryBundleNo || ""),
                                        DeliveryGroupNo: String(p.deliveryDatas?.DeliveryGroupNo || ""),
                                        DeliveryFeeCondition: "F",
                                        DeliveryFee: 579,
                                        DeliveryBasisMoney: "0",
                                        DeliveryGroupType: 10,
                                        PickupAddrNo: "38675970",
                                        ReturnAddrNo: "38675973",
                                        SubDeliveryGroupNoList: "",
                                        SendType: "0",
                                        SendDay: "3",
                                        SendDate: "",
                                        SendTime: "",
                                        del_hopeday: 0,
                                        del_hopeday_use: "N",
                                        GuaranteShippingCenterCd: "",
                                        GuaranteDeliveryGroupNo: 0
                                    };
                                    
                                    // API에 없는 키 추가
                                    p.ai_image_list = "";
                                    p.catalogue_no = "";
                                    p.catalogue_auth = "";
                                    p.catalogue_delete_chk = "";
                                    p.optionchangeMode = "";
                                    p.taxRate = "";
                                    p.property_detail_codes = "";
                                    
                                    // 불필요한 키 제거
                                    delete p.__type;
                                    delete p.gd_type;
                                    delete p.gd_sub_type;
                                    delete p.brand_valid_checkyn;
                                    delete p.goods_sales_period_check;
                                    delete p.move_seller_fee_nation_cd;
                                    delete p.ai_image_lists;
                                    delete p.selInfoOptionDatasStr;
                                    delete p.consumption_tax_rate;
                                    delete p.moveInfoDatas;
                                    delete p.moveWashingInfo;
                                    delete p.MoveOptionGroupDatas;
                                    
                                    // 3. 업데이트 요청
                                    const updateRes = await fetch('https://qsm.qoo10.jp/GMKT.INC.Gsm.Web/swe_NewGoodsBizService.asmx/UpdateProduct', {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        credentials: 'include',
                                        body: JSON.stringify({ pGoodsDatas: [p] })
                                    });
                                    const updateData = await updateRes.json();
                                    
                                    return {
                                        success: updateData.d?.ResultCode === 0,
                                        resultCode: updateData.d?.ResultCode,
                                        resultMsg: updateData.d?.ResultMsg
                                    };
                                } catch (error) {
                                    return { success: false, error: error.message };
                                }
                            },
                            args: [
                                gdNo,
                                productData.videoUrl || '',
                                productData.weight || 0.5,
                                productData.keywords || '',
                                uploadedImages
                            ]
                        });
                        
                        if (updateResult[0]?.result?.success) {
                            console.log('✅ [Qoo10] 추가 정보 업데이트 성공!');
                            
                            // ========== 옵션 이미지 자동 등록 시작 ==========
                            try {
                                // 1. 쇼피 상품 데이터에서 옵션 이미지 추출
                                const optionImages = [];
                                if (productData.tierVariation && productData.tierVariation.length > 0) {
                                    for (const tier of productData.tierVariation) {
                                        if (tier.option_list && Array.isArray(tier.option_list)) {
                                            for (const opt of tier.option_list) {
                                                const imageUrl = opt.image?.image_url || opt.image?.url;
                                                if (imageUrl) {
                                                    optionImages.push({
                                                        optionText: opt.option,
                                                        originalUrl: imageUrl
                                                    });
                                                }
                                            }
                                        }
                                    }
                                }
                                
                                console.log(`🖼️ [Qoo10] 옵션 이미지 ${optionImages.length}개 발견`);
                                
                                if (optionImages.length > 0) {
                                    // 2. 옵션 이미지를 Qoo10 서버에 업로드
                                    console.log('🖼️ [Qoo10] 옵션 이미지 업로드 시작...');
                                    const uploadedOptionImages = [];
                                    
                                    for (const optImg of optionImages) {
                                        try {
                                            const uploadedUrl = await uploadImageToQoo10(optImg.originalUrl, tabs[0].id);
                                            if (uploadedUrl) {
                                                uploadedOptionImages.push({
                                                    optionText: optImg.optionText,
                                                    imageUrl: uploadedUrl
                                                });
                                                console.log(`   ✅ ${optImg.optionText}: 업로드 성공`);
                                            } else {
                                                console.log(`   ⚠️ ${optImg.optionText}: 업로드 실패`);
                                            }
                                        } catch (uploadError) {
                                            console.log(`   ⚠️ ${optImg.optionText}: 업로드 오류 - ${uploadError.message}`);
                                        }
                                    }
                                    
                                    console.log(`🖼️ [Qoo10] 옵션 이미지 업로드 완료: ${uploadedOptionImages.length}/${optionImages.length}개`);
                                    
                                    if (uploadedOptionImages.length > 0) {
                                        // 3. ProductManagement 페이지 열기
                                        const editPageUrl = `https://qsm.qoo10.jp/GMKT.INC.Gsm.Web/Product/ProductManagement.aspx?type=M&gdno=${gdNo}&popupYn=Y`;
                                        
                                        console.log('🖼️ [Qoo10] 옵션 이미지 설정을 위한 페이지 열기...');
                                        const optionImageTab = await chrome.tabs.create({ url: editPageUrl, active: false });
                                        
                                        console.log('🔍 [Qoo10] 옵션 이미지 페이지 탭 ID:', optionImageTab.id);
                                        
                                        // 페이지 로드 대기
                                        await new Promise(resolve => setTimeout(resolve, 8000));
                                        
                                        // 4. 옵션 이미지 설정 및 저장
                                        const optionImageResult = await chrome.scripting.executeScript({
                                            target: { tabId: optionImageTab.id },
                                            func: async (uploadedOptionImages) => {
                                                try {
                                                    console.log('🖼️ 옵션 이미지 설정 시작...');
                                                    console.log('🔍 페이지 URL:', window.location.href);
                                                    
                                                    // 1. 먼저 "옵션이미지" 설정 버튼 찾아서 클릭 (영역 활성화)
                                                    const optionImageDiv = document.querySelector('#div_option_image_setting');
                                                    
                                                    if (optionImageDiv && optionImageDiv.style.display === 'none') {
                                                        console.log('🔍 옵션이미지 영역이 숨겨져 있음, 설정 버튼 찾기...');
                                                        
                                                        // 부모 요소에서 설정 버튼 찾기
                                                        let settingBtn = null;
                                                        let parent = optionImageDiv.parentElement;
                                                        
                                                        for (let i = 0; i < 5; i++) {
                                                            if (parent) {
                                                                const btn = parent.querySelector('button.set_enable[data-value=\"Y\"]');
                                                                if (btn && btn.textContent?.trim() === '설정') {
                                                                    settingBtn = btn;
                                                                    break;
                                                                }
                                                                parent = parent.parentElement;
                                                            }
                                                        }
                                                        
                                                        if (settingBtn) {
                                                            console.log('🔘 옵션이미지 설정 버튼 클릭!');
                                                            settingBtn.click();
                                                            await new Promise(r => setTimeout(r, 1000));
                                                        } else {
                                                            console.log('⚠️ 설정 버튼을 찾을 수 없음');
                                                        }
                                                    }
                                                    
                                                    // 2. 옵션 이미지 영역 다시 확인
                                                    const optionImageArea = document.querySelector('#div_option_image_setting');
                                                    if (!optionImageArea || optionImageArea.style.display === 'none') {
                                                        return { success: false, error: '옵션 이미지 영역을 활성화할 수 없습니다.' };
                                                    }
                                                    
                                                    console.log('✅ 옵션 이미지 영역 활성화됨');
                                                    
                                                    const optionItems = optionImageArea.querySelectorAll('ul > li');
                                                    console.log('📋 옵션 아이템:', optionItems.length + '개');
                                                    
                                                    if (optionItems.length === 0) {
                                                        return { success: false, error: '옵션 아이템이 없습니다.' };
                                                    }
                                                    
                                                    // OptionEvent.tempImage 초기화
                                                    if (typeof OptionEvent !== 'undefined') {
                                                        if (!OptionEvent.tempImage) {
                                                            OptionEvent.tempImage = [];
                                                        }
                                                    }
                                                    
                                                    let successCount = 0;
                                                    
                                                    // 각 옵션에 이미지 설정
                                                    optionItems.forEach((item) => {
                                                        const optionText = item.querySelector('.list_title span')?.textContent?.trim();
                                                        
                                                        // 매칭되는 이미지 찾기 (대소문자 무시)
                                                        const matchedImage = uploadedOptionImages.find(opt => 
                                                            opt.optionText.trim().toLowerCase() === optionText?.toLowerCase()
                                                        );
                                                        
                                                        if (matchedImage) {
                                                            const imgElement = item.querySelector('.img_wrap img, .list_content img');
                                                            
                                                            if (imgElement) {
                                                                // 이미지 URL 설정
                                                                imgElement.src = matchedImage.imageUrl;
                                                                
                                                                // 표시/숨김 처리
                                                                const contentDiv = item.querySelector('.list_content');
                                                                if (contentDiv && contentDiv.id) {
                                                                    const noImgDiv = document.getElementById(contentDiv.id + '_n');
                                                                    const hasImgDiv = document.getElementById(contentDiv.id + '_y');
                                                                    if (noImgDiv) noImgDiv.style.display = 'none';
                                                                    if (hasImgDiv) hasImgDiv.style.display = 'block';
                                                                }
                                                                
                                                                // OptionEvent.tempImage에 추가
                                                                if (typeof OptionEvent !== 'undefined') {
                                                                    OptionEvent.tempImage = OptionEvent.tempImage.filter(t => t.optionText !== optionText);
                                                                    OptionEvent.tempImage.push({
                                                                        optionText: optionText,
                                                                        image: matchedImage.imageUrl
                                                                    });
                                                                }
                                                                
                                                                successCount++;
                                                                console.log(`   ✅ ${optionText}: 이미지 설정 완료`);
                                                            }
                                                        }
                                                    });
                                                    
                                                    // 변경 플래그 설정
                                                    if (typeof ImageContents !== 'undefined') {
                                                        ImageContents.opt_img_chg_yn = "Y";
                                                    }
                                                    
                                                    console.log(`🖼️ 옵션 이미지 설정 완료: ${successCount}개`);
                                                    
                                                    // 수정하기 버튼 클릭 (자동 저장)
                                                    await new Promise(r => setTimeout(r, 1000));
                                                    
                                                    const updateBtn = document.querySelector('button[onclick*="ProductUpdate"]') ||
                                                                     document.querySelector('#btn_edit') ||
                                                                     document.querySelector('.btn_edit');
                                                    
                                                    if (updateBtn) {
                                                        updateBtn.click();
                                                        console.log('💾 수정하기 버튼 클릭!');
                                                        await new Promise(r => setTimeout(r, 2000));
                                                    } else if (typeof GoodsEventAction !== 'undefined' && GoodsEventAction.ProductUpdate) {
                                                        GoodsEventAction.ProductUpdate();
                                                        console.log('💾 GoodsEventAction.ProductUpdate() 호출!');
                                                        await new Promise(r => setTimeout(r, 2000));
                                                    }
                                                    
                                                    return {
                                                        success: true,
                                                        successCount: successCount,
                                                        totalOptions: optionItems.length
                                                    };
                                                    
                                                } catch (error) {
                                                    console.error('❌ 옵션 이미지 설정 오류:', error);
                                                    return { success: false, error: error.message };
                                                }
                                            },
                                            args: [uploadedOptionImages]
                                        });
                                        
                                        console.log('🔍 [DEBUG] optionImageResult:', JSON.stringify(optionImageResult, null, 2));
                                        
                                        // 5. 탭 닫기
                                        await new Promise(resolve => setTimeout(resolve, 2000));
                                        try {
                                            await chrome.tabs.remove(optionImageTab.id);
                                        } catch (e) {
                                            // 탭이 이미 닫혔을 수 있음
                                        }
                                        
                                        if (optionImageResult[0]?.result?.success) {
                                            console.log(`✅ [Qoo10] 옵션 이미지 등록 완료: ${optionImageResult[0].result.successCount}개`);
                                        } else {
                                            console.log('⚠️ [Qoo10] 옵션 이미지 등록 실패:', optionImageResult[0]?.result?.error);
                                        }
                                    }
                                }
                            } catch (optionImageError) {
                                console.log('⚠️ [Qoo10] 옵션 이미지 등록 오류:', optionImageError.message);
                                // 옵션 이미지 등록 실패해도 상품 등록은 성공했으므로 계속 진행
                            }
                            // ========== 옵션 이미지 자동 등록 끝 ==========
                            
                            // 추가 정보 업데이트 성공 시 반환
                            return {
                                success: true,
                                gdNo: gdNo,
                                message: '상품 등록 및 추가 정보 업데이트 성공',
                                isQABrand: false
                            };
                        } else {
                            console.log('⚠️ [Qoo10] 추가 정보 업데이트 실패:', updateResult[0]?.result);
                            // 추가 정보 업데이트 실패해도 상품 등록은 성공했으므로 반환
                            return {
                                success: true,
                                gdNo: gdNo,
                                message: '상품 등록 성공 (추가 정보 업데이트 실패)',
                                warning: '추가 정보(무게, 원산지, 키워드) 업데이트에 실패했습니다. 셀러센터에서 수동으로 설정해주세요.',
                                isQABrand: false
                            };
                        }
                    } else {
                        console.log('⚠️ [Qoo10] 셀러센터 탭이 열려있지 않아 추가 정보를 업데이트할 수 없습니다.');
                        // 탭이 없어도 상품 등록은 성공했으므로 반환
                        return {
                            success: true,
                            gdNo: gdNo,
                            message: '상품 등록 성공 (추가 정보 업데이트 불가)',
                            warning: '셀러센터 탭이 열려있지 않아 추가 정보(무게, 원산지, 키워드)를 업데이트할 수 없습니다. 셀러센터에서 수동으로 설정해주세요.',
                            isQABrand: false
                        };
                    }
                } catch (error) {
                    console.log('⚠️ [Qoo10] 추가 정보 업데이트 오류:', error);
                    // 에러가 발생해도 상품 등록은 성공했으므로 반환
                    return {
                        success: true,
                        gdNo: gdNo,
                        message: '상품 등록 성공 (추가 정보 업데이트 오류)',
                        warning: `추가 정보 업데이트 중 오류가 발생했습니다: ${error.message}. 셀러센터에서 수동으로 설정해주세요.`,
                        isQABrand: false
                    };
                }
            }
            
            // 추가 이미지 등록 (EditGoodsMultiImage API)
            if (productData.additionalImages && productData.additionalImages.length > 0) {
                try {
                    const imageParams = new URLSearchParams();
                    imageParams.append('v', '1.0');
                    imageParams.append('returnType', 'json');
                    imageParams.append('key', shopConfig.certKey);
                    imageParams.append('ItemCode', itemId);
                    
                    // 추가 이미지 (EnlargedImage1~9)
                    const additionalImgs = productData.additionalImages.slice(0, 9);
                    additionalImgs.forEach((imgUrl, index) => {
                        imageParams.append(`EnlargedImage${index + 1}`, imgUrl);
                    });
                    
                    console.log('📷 [Qoo10] 추가 이미지 등록 시작:', additionalImgs.length, '개');
                    
                    const imageResponse = await fetch('https://api.qoo10.jp/GMKT.INC.Front.QAPIService/ebayjapan.qapi/ItemsContents.EditGoodsMultiImage', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/x-www-form-urlencoded',
                            'QAPIVersion': '1.0',
                            'GiosisCertificationKey': shopConfig.certKey
                        },
                        body: imageParams.toString()
                    });
                    
                    const imageResult = await imageResponse.json();
                    console.log('📥 [Qoo10] EditGoodsMultiImage 응답:', imageResult);
                    
                    if (imageResult.ResultCode === 0) {
                        console.log('✅ [Qoo10] 추가 이미지 등록 완료!');
                    } else {
                        console.log('⚠️ [Qoo10] 추가 이미지 등록 실패:', imageResult.ResultMsg);
                    }
                } catch (imageError) {
                    console.log('⚠️ [Qoo10] 추가 이미지 등록 오류:', imageError.message);
                }
            }
            
            // 추가 이미지 등록 (EditGoodsMultiImage API)
            if (productData.additionalImages && productData.additionalImages.length > 0) {
                try {
                    const imageParams = new URLSearchParams();
                    imageParams.append('v', '1.0');
                    imageParams.append('returnType', 'json');
                    imageParams.append('key', shopConfig.certKey);
                    imageParams.append('ItemCode', itemId);
                    
                    // 추가 이미지 (EnlargedImage1~9)
                    const additionalImgs = productData.additionalImages.slice(0, 9);
                    additionalImgs.forEach((imgUrl, index) => {
                        imageParams.append(`EnlargedImage${index + 1}`, imgUrl);
                    });
                    
                    console.log('📷 [Qoo10] 추가 이미지 등록 시작:', additionalImgs.length, '개');
                    
                    const imageResponse = await fetch('https://api.qoo10.jp/GMKT.INC.Front.QAPIService/ebayjapan.qapi/ItemsContents.EditGoodsMultiImage', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/x-www-form-urlencoded',
                            'QAPIVersion': '1.0',
                            'GiosisCertificationKey': shopConfig.certKey
                        },
                        body: imageParams.toString()
                    });
                    
                    const imageResult = await imageResponse.json();
                    console.log('📥 [Qoo10] EditGoodsMultiImage 응답:', imageResult);
                    
                    if (imageResult.ResultCode === 0) {
                        console.log('✅ [Qoo10] 추가 이미지 등록 완료!');
                    } else {
                        console.log('⚠️ [Qoo10] 추가 이미지 등록 실패:', imageResult.ResultMsg);
                    }
                } catch (imageError) {
                    console.log('⚠️ [Qoo10] 추가 이미지 등록 오류:', imageError.message);
                }
            }
            
            // 원산지/키워드는 API에서 지원하지 않음 - 셀러센터에서 수동 설정 필요
            console.log('⚠️ [Qoo10] 참고: 원산지/키워드는 API 미지원 - 셀러센터에서 수동 설정 필요');
            
            return {
                success: true,
                gdNo: itemId,
                message: '상품 등록 및 추가 정보 업데이트 성공',
                isQABrand: false
            };
        } else {
            throw new Error(result.ResultMsg || '상품 등록 실패');
        }
        
    } catch (error) {
        console.error('❌ [Qoo10] 상품 등록 오류:', error);
        throw error;
    }
}

/**
 * 큐텐 재팬 상품 등록 메시지 핸들러