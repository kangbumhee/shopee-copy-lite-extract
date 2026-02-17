async function handleRegisterQoo10OptionImages(request, sendResponse) {
    try {
        const { gdNo, tierVariation, shopIndex = 0 } = request;
        
        console.log('📷 [Qoo10] 옵션 이미지만 등록 시작:', { gdNo, optionCount: tierVariation?.length || 0 });
        
        if (!gdNo || !tierVariation || tierVariation.length === 0) {
            sendResponse({ success: false, error: '상품 코드 또는 옵션 정보가 없습니다.' });
            return;
        }
        
        // 1. 옵션 이미지 추출
        const optionImages = [];
        for (const tier of tierVariation) {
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
        
        if (optionImages.length === 0) {
            sendResponse({ success: false, error: '옵션 이미지가 없습니다.' });
            return;
        }
        
        console.log(`📷 [Qoo10] 옵션 이미지 ${optionImages.length}개 발견`);
        
        // 2. QSM 탭 찾기 또는 생성
        const tabs = await chrome.tabs.query({ url: '*://qsm.qoo10.jp/*' });
        let qsmTab = tabs[0];
        
        if (!qsmTab) {
            qsmTab = await chrome.tabs.create({ url: 'https://qsm.qoo10.jp/', active: false });
            await new Promise(resolve => setTimeout(resolve, 5000));
        }
        
        // 3. 옵션 이미지 업로드
        const uploadedOptionImages = [];
        for (const optImg of optionImages) {
            try {
                const uploadedUrl = await uploadImageToQoo10(optImg.originalUrl, qsmTab.id);
                if (uploadedUrl) {
                    uploadedOptionImages.push({
                        optionText: optImg.optionText,
                        imageUrl: uploadedUrl
                    });
                    console.log(`   ✅ ${optImg.optionText}: 업로드 성공`);
                }
            } catch (uploadError) {
                console.log(`   ⚠️ ${optImg.optionText}: 업로드 오류 - ${uploadError.message}`);
            }
        }
        
        if (uploadedOptionImages.length === 0) {
            sendResponse({ success: false, error: '옵션 이미지 업로드 실패' });
            return;
        }
        
        console.log(`📷 [Qoo10] 옵션 이미지 업로드 완료: ${uploadedOptionImages.length}/${optionImages.length}개`);
        
        // 4. ProductManagement 페이지 열기
        const editPageUrl = `https://qsm.qoo10.jp/GMKT.INC.Gsm.Web/Product/ProductManagement.aspx?type=M&gdno=${gdNo}&popupYn=Y`;
        
        const optionImageTab = await chrome.tabs.create({
            url: editPageUrl,
            active: false
        });
        
        // 탭 로드 완료 대기
        await new Promise((resolve) => {
            const listener = (tabId, changeInfo) => {
                if (tabId === optionImageTab.id && changeInfo.status === 'complete') {
                    chrome.tabs.onUpdated.removeListener(listener);
                    resolve();
                }
            };
            chrome.tabs.onUpdated.addListener(listener);
        });
        
        console.log('📄 페이지 로드 완료');
        await new Promise(r => setTimeout(r, 2000));
        
        // 5. 옵션 이미지 설정
        const optionImageResult = await chrome.scripting.executeScript({
            target: { tabId: optionImageTab.id },
            world: 'MAIN',  // 페이지의 JavaScript 컨텍스트에서 실행
            func: async (uploadedImages) => {
                try {
                    console.log('🖼️ 옵션 이미지 설정 시작...');
                    console.log('📦 전달받은 이미지:', uploadedImages);
                    
                    // 1. OptionEvent 대기
                    let waitCount = 0;
                    while (typeof OptionEvent === 'undefined' && waitCount < 6) {
                        await new Promise(r => setTimeout(r, 500));
                        waitCount++;
                    }
                    
                    if (typeof OptionEvent === 'undefined') {
                        return { success: false, error: 'OptionEvent가 정의되지 않았습니다.' };
                    }
                    console.log('✅ OptionEvent 발견!');
                    
                    // 2. 설정 버튼 클릭
                    const settingBtn = document.querySelector('.image_info_wrap.image_option button.set_enable[data-value="Y"]');
                    if (settingBtn) {
                        settingBtn.click();
                        console.log('🔘 설정 버튼 클릭!');
                        await new Promise(r => setTimeout(r, 500));
                    }
                    
                    // 3. SetOptionImgLayer 호출
                    if (typeof OptionEvent.SetOptionImgLayer !== 'function') {
                        return { success: false, error: 'SetOptionImgLayer 없음' };
                    }
                    OptionEvent.SetOptionImgLayer();
                    console.log('📋 URL 레이어 열림!');
                    await new Promise(r => setTimeout(r, 500));
                    
                    // 4. 레이어 확인
                    const urlLayer = document.querySelector('#layerpopup_option_img_url_upload');
                    if (!urlLayer) {
                        return { success: false, error: 'URL 레이어 없음' };
                    }
                    
                    // 5. URL 입력
                    const inputs = urlLayer.querySelectorAll('input.ipt_option_img_url');
                    const optionItems = document.querySelectorAll('#div_option_image_setting ul > li');
                    console.log(`📝 입력필드: ${inputs.length}개, 옵션: ${optionItems.length}개`);
                    
                    let successCount = 0;
                    inputs.forEach((input, idx) => {
                        if (idx < optionItems.length) {
                            const optionText = optionItems[idx].querySelector('.list_title span')?.textContent?.trim() || '';
                            const matched = uploadedImages.find(img => 
                                img.optionText.toLowerCase() === optionText.toLowerCase()
                            );
                            if (matched) {
                                input.value = matched.imageUrl;
                                console.log(`✅ [${idx}] ${optionText}`);
                                successCount++;
                            }
                        }
                    });
                    
                    // 6. ApplyOptionImageUrlUpload
                    if (typeof OptionEvent.ApplyOptionImageUrlUpload === 'function') {
                        OptionEvent.ApplyOptionImageUrlUpload();
                        console.log('🔄 ApplyOptionImageUrlUpload 호출!');
                        await new Promise(r => setTimeout(r, 1000));
                    }
                    
                    // 7. 저장
                    if (typeof GoodsEventAction !== 'undefined' && typeof GoodsEventAction.ProductUpdate === 'function') {
                        console.log('💾 ProductUpdate 호출!');
                        GoodsEventAction.ProductUpdate();
                    }
                    
                    await new Promise(r => setTimeout(r, 1000));
                    
                    return { success: true, successCount, total: optionItems.length };
                    
                } catch (err) {
                    console.error('❌ executeScript 내부 에러:', err.message);
                    return { success: false, error: err.message };
                }
            },
            args: [uploadedOptionImages]
        });
        
        console.log('📋 executeScript 결과:', optionImageResult);
        
        await chrome.tabs.remove(optionImageTab.id);
        
        if (optionImageResult && optionImageResult[0] && optionImageResult[0].result?.success) {
            console.log(`✅ [Qoo10] 옵션 이미지 등록 완료: ${optionImageResult[0].result.successCount}개`);
            sendResponse({ success: true, successCount: optionImageResult[0].result.successCount });
        } else {
            const error = optionImageResult?.[0]?.result?.error || '알 수 없는 오류';
            console.error('⚠️ [Qoo10] 옵션 이미지 등록 실패:', error);
            sendResponse({ success: false, error: error });
        }
    } catch (error) {
        console.error('❌ [Qoo10] 옵션 이미지 등록 오류:', error);
        sendResponse({ success: false, error: error.message });
    }
}
