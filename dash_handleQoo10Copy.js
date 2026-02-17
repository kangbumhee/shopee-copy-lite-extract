async function handleQoo10Copy() {
    const enableQoo10Copy = document.getElementById('enableQoo10Copy')?.checked;
    if (!enableQoo10Copy) {
        console.log('📋 [Qoo10] 큐텐 복사 옵션이 비활성화되어 있습니다.');
        return;
    }

    // 선택된 큐텐 샵 가져오기
    const selectedQoo10Shops = await getSelectedQoo10Shops();
    if (!selectedQoo10Shops || selectedQoo10Shops.length === 0) {
        showAlert('복사할 큐텐 샵을 1개 이상 선택해주세요.', 'error');
        console.log('📋 [Qoo10] 선택된 큐텐 샵이 없습니다.');
        return;
    }

    // DeepL 번역 옵션 확인
    const enableDeepLTranslation = document.getElementById('enableDeepLTranslation')?.checked || false;
    
    // DeepL API Key 가져오기
    let deepLApiKey = '';
    if (enableDeepLTranslation) {
        const result = await chrome.storage.local.get(['deepLApiKey']);
        deepLApiKey = result.deepLApiKey || '';
        if (!deepLApiKey) {
            console.warn('⚠️ [Qoo10] DeepL API Key가 설정되지 않았습니다. 번역 없이 진행합니다.');
        }
    }

    // 선택된 상품 정보 가져오기
    const productsToCopy = Array.from(selectedProducts).map(productId => {
        return products.find(p => String(p.item_id) === String(productId));
    }).filter(p => p); // undefined 제거

    if (productsToCopy.length === 0) {
        console.log('📋 [Qoo10] 복사할 상품이 없습니다.');
        return;
    }

    console.log(`📋 [Qoo10] 큐텐 복사 시작: ${productsToCopy.length}개 상품, ${selectedQoo10Shops.length}개 샵`);

    const resultsContainer = document.getElementById('copyResults');
    const existingContent = resultsContainer.innerHTML;
    
    // 큐텐 복사 진행 상태 표시
    resultsContainer.innerHTML = existingContent + `
        <div style="margin-top: 16px; padding: 12px; background: #fff8e1; border: 1px solid #ffcc02; border-radius: 8px;">
            <div style="font-weight: bold; color: #f57c00; margin-bottom: 8px;">🇯🇵 큐텐 재팬 복사 진행 중...</div>
            <div style="font-size: 12px; color: #666;">
                상품 ${productsToCopy.length}개 × 샵 ${selectedQoo10Shops.length}개 = 총 ${productsToCopy.length * selectedQoo10Shops.length}개 등록 시도
            </div>
        </div>
    `;

    const qoo10Results = [];

    // 에러 팝업 표시 함수
    function showErrorPopup(message) {
        // 기존 팝업 제거
        const existingPopup = document.getElementById('error-popup-modal');
        if (existingPopup) existingPopup.remove();
        
        const popup = document.createElement('div');
        popup.id = 'error-popup-modal';
        popup.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: #fff;
            border: 3px solid #e74c3c;
            border-radius: 12px;
            padding: 30px;
            z-index: 999999;
            box-shadow: 0 10px 40px rgba(0,0,0,0.3);
            max-width: 500px;
            text-align: center;
            animation: shake 0.5s ease-in-out;
        `;
        
        popup.innerHTML = `
            <style>
                @keyframes shake {
                    0%, 100% { transform: translate(-50%, -50%) rotate(0deg); }
                    25% { transform: translate(-50%, -50%) rotate(-2deg); }
                    75% { transform: translate(-50%, -50%) rotate(2deg); }
                }
            </style>
            <div style="font-size: 48px; margin-bottom: 15px;">⚠️</div>
            <div style="font-size: 18px; font-weight: bold; color: #e74c3c; margin-bottom: 15px;">등록 실패</div>
            <div style="font-size: 14px; color: #333; margin-bottom: 20px; line-height: 1.6;">${message}</div>
            <button id="error-popup-close" style="
                background: #e74c3c;
                color: white;
                border: none;
                padding: 12px 30px;
                border-radius: 6px;
                font-size: 14px;
                cursor: pointer;
            ">확인</button>
        `;
        
        // 배경 오버레이
        const overlay = document.createElement('div');
        overlay.id = 'error-popup-overlay';
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0,0,0,0.5);
            z-index: 999998;
        `;
        
        document.body.appendChild(overlay);
        document.body.appendChild(popup);
        
        // 닫기 버튼
        document.getElementById('error-popup-close').onclick = () => {
            popup.remove();
            overlay.remove();
        };
        
        // 오버레이 클릭으로 닫기
        overlay.onclick = () => {
            popup.remove();
            overlay.remove();
        };
    }

    // 경고 팝업 표시 함수
    function showWarningPopup(gdNo, message) {
        // 기존 팝업 제거
        const existingPopup = document.getElementById('warning-popup-modal');
        const existingOverlay = document.getElementById('warning-popup-overlay');
        if (existingPopup) existingPopup.remove();
        if (existingOverlay) existingOverlay.remove();
        
        // 오버레이
        const overlay = document.createElement('div');
        overlay.id = 'warning-popup-overlay';
        overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:9998;';
        
        // 팝업
        const popup = document.createElement('div');
        popup.id = 'warning-popup-modal';
        popup.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:white;padding:30px;border-radius:10px;box-shadow:0 4px 20px rgba(0,0,0,0.3);z-index:9999;max-width:450px;text-align:center;border:3px solid #f39c12;';
        
        popup.innerHTML = `
            <div style="font-size:48px;margin-bottom:15px;">⚠️</div>
            <h3 style="margin:0 0 15px 0;color:#f39c12;">QA 브랜드 상품 안내</h3>
            <p style="margin:0 0 10px 0;font-weight:bold;">상품코드: ${gdNo}</p>
            <p style="margin:0 0 20px 0;color:#666;line-height:1.6;">${message}</p>
            <button id="warning-popup-close" style="padding:10px 30px;background:#f39c12;color:white;border:none;border-radius:5px;cursor:pointer;font-size:16px;">확인</button>
        `;
        
        document.body.appendChild(overlay);
        document.body.appendChild(popup);
        
        // 닫기
        document.getElementById('warning-popup-close').onclick = () => {
            popup.remove();
            overlay.remove();
        };
        overlay.onclick = () => {
            popup.remove();
            overlay.remove();
        };
    }

    // 각 상품에 대해 큐텐 등록
    for (const product of productsToCopy) {
        for (const qoo10Shop of selectedQoo10Shops) {
            try {
                console.log(`📤 [Qoo10] 상품 등록 시작: ${product.item_name} → ${qoo10Shop.shopName || '큐텐 샵'}`);

                // background.js의 큐텐 등록 함수 호출
                const response = await chrome.runtime.sendMessage({
                    action: 'registerQoo10Product',
                    shopeeProduct: product,
                    qoo10ShopConfig: qoo10Shop,
                    enableTranslation: enableDeepLTranslation,
                    deepLApiKey: deepLApiKey
                });

                // 건너뛰기 응답 처리
                if (response && response.skip) {
                    qoo10Results.push({
                        success: false,
                        skip: true,
                        productName: product.item_name,
                        shopName: qoo10Shop.shopName,
                        message: response.message || '건너뛰어짐'
                    });
                    console.log(`⏭️ [Qoo10] 상품 건너뛰기: ${product.item_name} → ${qoo10Shop.shopName} (${response.message || '이유 없음'})`);
                    continue; // 다음 상품으로 진행
                }
                
                if (response && response.success) {
                    qoo10Results.push({
                        success: true,
                        productName: product.item_name,
                        shopName: qoo10Shop.shopName,
                        itemId: response.gdNo || response.itemId,
                        message: response.message
                    });
                    console.log(`✅ [Qoo10] 상품 등록 성공: ${product.item_name} → ${qoo10Shop.shopName} (Item ID: ${response.gdNo || response.itemId})`);
                    
                    // QA 브랜드 경고 팝업
                    if (response.warning) {
                        showWarningPopup(response.gdNo || response.itemId, response.warning);
                    }
                } else {
                    const errorMsg = response?.error || '등록 실패';
                    // 셀러센터/로그인 관련 에러는 팝업으로 표시
                    if (errorMsg && (errorMsg.includes('셀러센터') || errorMsg.includes('로그인'))) {
                        showErrorPopup(errorMsg);
                        qoo10Results.push({
                            success: false,
                            productName: product.item_name,
                            shopName: qoo10Shop.shopName,
                            error: errorMsg
                        });
                        console.error(`❌ [Qoo10] 상품 등록 실패: ${product.item_name} → ${qoo10Shop.shopName}`, errorMsg);
                        return; // 전체 등록 프로세스 중단
                    }
                    
                    qoo10Results.push({
                        success: false,
                        productName: product.item_name,
                        shopName: qoo10Shop.shopName,
                        error: errorMsg
                    });
                    console.error(`❌ [Qoo10] 상품 등록 실패: ${product.item_name} → ${qoo10Shop.shopName}`, errorMsg);
                }
            } catch (error) {
                // 셀러센터/로그인 관련 에러는 팝업으로 표시
                if (error.message && (error.message.includes('셀러센터') || error.message.includes('로그인'))) {
                    showErrorPopup(error.message);
                    // 에러 발생 시 더 이상 진행하지 않음
                    qoo10Results.push({
                        success: false,
                        productName: product.item_name,
                        shopName: qoo10Shop.shopName,
                        error: error.message
                    });
                    console.error(`❌ [Qoo10] 상품 등록 오류: ${product.item_name} → ${qoo10Shop.shopName}`, error);
                    return; // 전체 등록 프로세스 중단
                }
                
                qoo10Results.push({
                    success: false,
                    productName: product.item_name,
                    shopName: qoo10Shop.shopName,
                    error: error.message
                });
                console.error(`❌ [Qoo10] 상품 등록 오류: ${product.item_name} → ${qoo10Shop.shopName}`, error);
            }
        }
    }

    // 큐텐 복사 결과 표시
    const successCount = qoo10Results.filter(r => r.success).length;
    const skipCount = qoo10Results.filter(r => r.skip).length;
    const failCount = qoo10Results.filter(r => !r.success && !r.skip).length;

    let qoo10ResultsHtml = `
        <div style="margin-top: 16px; padding: 12px; background: ${successCount > 0 ? '#e8f5e9' : '#ffebee'}; border: 1px solid ${successCount > 0 ? '#4caf50' : '#f44336'}; border-radius: 8px;">
            <div style="font-weight: bold; color: ${successCount > 0 ? '#2e7d32' : '#c62828'}; margin-bottom: 8px;">
                🇯🇵 큐텐 재팬 복사 완료
            </div>
            <div style="font-size: 13px; margin-bottom: 8px;">
                성공: <strong>${successCount}</strong>${skipCount > 0 ? ` / 건너뜀: <strong>${skipCount}</strong>` : ''} / 실패: <strong>${failCount}</strong> / 총: <strong>${qoo10Results.length}</strong>
            </div>
    `;

        // 상세 결과 표시
        if (qoo10Results.length > 0) {
            qoo10ResultsHtml += '<div style="max-height: 200px; overflow-y: auto; margin-top: 8px;">';
            qoo10Results.forEach(result => {
                let bgColor, textColor, icon;
                if (result.skip) {
                    bgColor = '#fff3e0';
                    textColor = '#e65100';
                    icon = '⏭️';
                } else if (result.success) {
                    bgColor = '#c8e6c9';
                    textColor = '#1b5e20';
                    icon = '✅';
                } else {
                    bgColor = '#ffcdd2';
                    textColor = '#b71c1c';
                    icon = '❌';
                }
                
                qoo10ResultsHtml += `
                    <div style="padding: 6px 8px; margin-bottom: 4px; background: ${bgColor}; color: ${textColor}; border-radius: 4px; font-size: 11px;">
                        ${icon} <strong>${result.productName}</strong> → ${result.shopName}
                        ${result.success ? ` (Item ID: ${result.itemId})` : result.skip ? ` (${result.message || '건너뜀'})` : ` (오류: ${result.error})`}
                    </div>
                `;
            });
            qoo10ResultsHtml += '</div>';
        }

    qoo10ResultsHtml += '</div>';

    // 기존 결과에 큐텐 결과 추가
    resultsContainer.innerHTML = existingContent + qoo10ResultsHtml;
}