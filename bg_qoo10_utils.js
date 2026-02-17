// ========== bg_qoo10_utils.js (Qoo10 변환, 이미지, 배송, 카테고리) ==========

// convertShopeeOptionsToQoo10

async function convertShopeeOptionsToQoo10(tierVariation, modelList, productTitle) {
    if (!tierVariation || !modelList || modelList.length === 0) {
        return { itemType: '', basePrice: 0 };
    }

    // tierVariation 구조 확인 로그
    console.log('🔍 [Option] tierVariation:', JSON.stringify(tierVariation, null, 2));
    console.log('🔍 [Option] modelList sample:', JSON.stringify(modelList[0], null, 2));

    // 옵션명 추출 (name 배열 또는 tier_list)
    let optionNames = [];
    let optionsList = [];

    if (tierVariation.name && Array.isArray(tierVariation.name)) {
        optionNames = tierVariation.name;
    } else if (tierVariation.tier_list && Array.isArray(tierVariation.tier_list)) {
        optionNames = tierVariation.tier_list.map(t => t.name || 'Option');
    } else if (Array.isArray(tierVariation)) {
        optionNames = tierVariation.map(t => t.name || 'Option');
    } else if (tierVariation.name) {
        optionNames = [tierVariation.name];
    }

    if (tierVariation.option && Array.isArray(tierVariation.option)) {
        optionsList = tierVariation.option;
    } else if (tierVariation.tier_list && Array.isArray(tierVariation.tier_list)) {
        optionsList = tierVariation.tier_list.map(t => t.option_list || []);
    } else if (tierVariation.option_list && Array.isArray(tierVariation.option_list)) {
        optionsList = tierVariation.option_list;
    } else if (Array.isArray(tierVariation)) {
        optionsList = tierVariation.map(t => t.option_list || t.option || []);
    }

    console.log('🔍 [Option] 추출된 옵션명:', optionNames);
    console.log('🔍 [Option] 추출된 옵션값:', optionsList);

    // 옵션이 없으면 단일 상품
    if (optionNames.length === 0) {
        return { itemType: '', basePrice: 0 };
    }

    // 가격 수집 함수 (재시도 가능)
    async function collectPrices(isRetry = false) {
        let allPrices = [];

        for (const model of modelList) {
            const modelSku = model.model_sku || '';
            const sgdPrice = model.price_info?.[0]?.current_price || model.price || 0;
            const stock = model.stock_info_v2?.summary_info?.total_available_stock || model.stock || 0;
            const tierIndex = model.tier_index || [];
            
            // 옵션 값 이름 추출
            let optionValueNames = [];
            for (let i = 0; i < tierIndex.length; i++) {
                const idx = tierIndex[i];
                const tierOptions = optionsList[i] || [];
                
                let optValue = '';
                if (Array.isArray(tierOptions) && tierOptions[idx]) {
                    optValue = tierOptions[idx].option || tierOptions[idx].name || tierOptions[idx] || `Option${idx}`;
                    if (typeof optValue === 'object') {
                        optValue = optValue.option || optValue.name || `Option${idx}`;
                    }
                } else if (typeof tierOptions === 'object' && tierOptions.option_list) {
                    optValue = tierOptions.option_list[idx]?.option || tierOptions.option_list[idx]?.name || `Option${idx}`;
                }
                
                optionValueNames.push(String(optValue));
            }
            
            const optionDisplayName = optionValueNames.join(' / ');
            
            // 가격 조회 (재시도면 무조건 다이얼로그)
            const priceResult = await getJpyPrice(modelSku, sgdPrice, optionDisplayName, false);
            
            allPrices.push({
                model,
                price: priceResult.price,
                stock: stock,
                tierIndex,
                optionValueNames,
                modelSku: modelSku || '0',
                source: priceResult.source
            });
            
            console.log(`🔍 [Option] 모델: ${optionDisplayName}, SKU: ${modelSku}, 가격: ¥${priceResult.price}`);
        }

        return allPrices;
    }

    // 가격 범위 검증 함수 (최고가 기준)
    function validatePriceRange(allPrices) {
        const maxPrice = Math.max(...allPrices.map(p => p.price));
        const errors = [];
        
        for (const priceData of allPrices) {
            const additionalPrice = priceData.price - maxPrice; // 음수 또는 0
            const percentage = Math.abs(additionalPrice / maxPrice) * 100;
            
            // Qoo10 규칙: -50% ~ +50% (최고가 기준이므로 -50% 초과 여부 확인)
            if (percentage > 50) {
                errors.push({
                    option: priceData.optionValueNames.join(' / '),
                    price: priceData.price,
                    additional: additionalPrice,
                    percentage: percentage.toFixed(1),
                    message: `${priceData.optionValueNames.join(' / ')}: 차액 ¥${additionalPrice} (-${percentage.toFixed(1)}%) - 50% 초과!`
                });
            }
        }
        
        return { maxPrice, errors };
    }

    // 가격 재입력 다이얼로그
    async function showPriceRangeErrorDialog(errors, allPrices) {
        return new Promise(async (resolve) => {
            try {
                const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
                
                if (tab && tab.id) {
                    chrome.tabs.sendMessage(tab.id, {
                        action: 'showPriceRangeError',
                        data: {
                            errors,
                            allPrices: allPrices.map(p => ({
                                option: p.optionValueNames.join(' / '),
                                price: p.price,
                                sku: p.modelSku
                            }))
                        }
                    }, (response) => {
                        if (chrome.runtime.lastError || !response) {
                            console.log('⚠️ 다이얼로그 실패, 가격 조정 필요');
                            resolve({ retry: false });
                        } else {
                            resolve(response);
                        }
                    });
                } else {
                    resolve({ retry: false });
                }
            } catch (error) {
                console.log('⚠️ 다이얼로그 오류:', error);
                resolve({ retry: false });
            }
            
            // 60초 타임아웃
            setTimeout(() => resolve({ retry: false }), 60000);
        });
    }

    // 첫 번째 가격 수집
    let allPrices = await collectPrices(false);
    let validation = validatePriceRange(allPrices);
    
    // 가격 범위 오류가 있으면 재입력 요청
    let retryCount = 0;
    while (validation.errors.length > 0 && retryCount < 3) {
        console.log('⚠️ [Qoo10] 옵션 가격 범위 오류:', validation.errors);
        
        const response = await showPriceRangeErrorDialog(validation.errors, allPrices);
        
        // 건너뛰기 선택
        if (response.skip) {
            console.log('⏭️ [Qoo10] 사용자가 이 상품 건너뛰기 선택');
            return { skip: true, reason: '옵션 가격 차이 50% 초과로 건너뜀' };
        }
        
        if (!response.retry) {
            // 재시도 안 함 - 가격 자동 조정 (최고가 기준)
            console.log('📊 [Qoo10] 가격 자동 조정 중... (최고가 기준)');
            const maxAllowedDiscount = Math.floor(validation.maxPrice * 0.5); // 50%로 제한
            
            for (const priceData of allPrices) {
                const discount = validation.maxPrice - priceData.price; // 양수 또는 0
                if (discount > maxAllowedDiscount) {
                    priceData.price = validation.maxPrice - maxAllowedDiscount;
                    console.log(`  조정: ${priceData.optionValueNames.join(' / ')} → ¥${priceData.price}`);
                }
            }
            break;
        }
        
        // 재시도
        allPrices = await collectPrices(true);
        validation = validatePriceRange(allPrices);
        retryCount++;
    }

    // 최고가를 기준으로 설정 (마이너스 추가금 방식)
    const maxPrice = Math.max(...allPrices.map(p => p.price));
    let itemTypeArray = [];
    
    // Qoo10 ItemType 형식으로 변환 (최고가 기준, 마이너스 추가금)
    for (const priceData of allPrices) {
        let additionalPrice = Math.round(priceData.price - maxPrice); // 음수 또는 0
        
        // Qoo10 규칙: 추가금은 기본가의 -50% ~ +50%
        const maxDiscount = Math.floor(maxPrice * 0.5);
        if (additionalPrice < -maxDiscount) {
            console.log(`⚠️ [Qoo10] 할인 50% 제한 적용: ¥${additionalPrice} → ¥${-maxDiscount}`);
            additionalPrice = -maxDiscount;
        }
        
        const stock = priceData.stock;
        const sellerCode = priceData.modelSku || '0';
        
        let itemTypePart = '';
        
        if (optionNames.length === 1) {
            const optName = optionNames[0] || 'Option';
            const optValue = priceData.optionValueNames[0] || 'Default';
            itemTypePart = `${optName}||*${optValue}||*${additionalPrice}||*${stock}||*${sellerCode}`;
        } else if (optionNames.length >= 2) {
            const optName1 = optionNames[0] || 'Option1';
            const optValue1 = priceData.optionValueNames[0] || 'Default';
            const optName2 = optionNames[1] || 'Option2';
            const optValue2 = priceData.optionValueNames[1] || 'Default';
            itemTypePart = `${optName1}||*${optValue1}||*${optName2}||*${optValue2}||*${additionalPrice}||*${stock}||*${sellerCode}`;
        }
        
        itemTypeArray.push(itemTypePart);
        console.log(`  ✅ 옵션: ${priceData.optionValueNames.join(' / ')}, 추가금: ¥${additionalPrice}, 재고: ${stock}`);
    }

    const itemType = itemTypeArray.join('$$');
    
    console.log('📦 [Qoo10] 최종 ItemType:', itemType);
    console.log('📦 [Qoo10] 기본가격:', maxPrice, '(최고가 기준)');

    return {
        itemType,
        basePrice: maxPrice
    };
}

async function convertShopeeToQoo10(shopeeProduct, options = {}) {

// uploadImageToQoo10

async function uploadImageToQoo10(imageUrl, tabId) {
    try {
        console.log('📤 [Qoo10] 이미지 업로드 시작:', imageUrl);
        
        const uploadResult = await chrome.scripting.executeScript({
            target: { tabId: tabId },
            func: async (url) => {
                try {
                    // 1. Shopee 이미지를 Blob으로 가져오기
                    const imageResponse = await fetch(url);
                    if (!imageResponse.ok) {
                        throw new Error(`이미지 다운로드 실패: ${imageResponse.status}`);
                    }
                    const imageBlob = await imageResponse.blob();
                    
                    // 2. FormData 생성
                    const formData = new FormData();
                    formData.append('file', imageBlob, 'image.jpg');
                    
                    // 3. 올바른 URL 파라미터로 업로드
                    const uploadUrl = 'https://qsm.qoo10.jp/GMKT.INC.Gsm.Web/Common/Page/WebProxy.aspx?' + 
                        'size=10000000&ext=image&folder=temp%2FGoods&date=daily&basepath=gdimage&' +
                        'width=0&height=0&stillimage=&quality=95&multiImage=0:0:95:N:N:0&' +
                        'allsizeResize=0&remainSrcImage=N&result_flag=txt&' +
                        'callUrl=https%3A%2F%2Fencoding.image-qoo10.jp%2FGMKT.INC.FileUpload%2FUpload.aspx&callback=';
                    
                    const uploadResponse = await fetch(uploadUrl, {
                        method: 'POST',
                        credentials: 'include',
                        body: formData
                    });
                    
                    const uploadText = await uploadResponse.text();
                    console.log('📤 [Qoo10] 업로드 응답:', uploadText);
                    
                    // 4. 응답에서 path 추출 (result:OK,path: 형식)
                    // 응답 예: result:OK,path:/temp/Goods/2025/12/29/xxx.jpg,...
                    const pathMatch = uploadText.match(/path:([^,]+)/);
                    if (pathMatch) {
                        const path = pathMatch[1];
                        const fullUrl = 'https://gd.image-qoo10.jp' + path;
                        console.log('✅ [Qoo10] 이미지 업로드 성공:', fullUrl);
                        return fullUrl;
                    }
                    
                    throw new Error('업로드 응답에서 path를 찾을 수 없음: ' + uploadText);
                } catch (error) {
                    console.error('❌ [Qoo10] 이미지 업로드 오류:', error);
                    return null;
                }
            },
            args: [imageUrl]
        });
        
        return uploadResult[0]?.result || null;
    } catch (error) {
        console.error('❌ [Qoo10] 이미지 업로드 함수 오류:', error);
        return null;
    }
}

/**
 * Qoo10 브랜드 번호 조회
 * @param {string} certKey - 큐텐 인증 키
 * @param {string} keyword - 브랜드명 키워드
 * @returns {Promise<string|null>} - 브랜드 번호 (없으면 null)
 */
async function searchQoo10Brand(certKey, keyword) {

// getQoo10ShippingNo

function getQoo10ShippingNo(weightKg, shopConfig = null) {
    const weight = parseFloat(weightKg) || 0;
    
    // shopConfig에 shippingCodes가 있으면 사용
    if (shopConfig && shopConfig.shippingCodes && Array.isArray(shopConfig.shippingCodes) && shopConfig.shippingCodes.length > 0) {
        // 무게 범위에 맞는 배송비 코드 찾기
        for (const shippingCode of shopConfig.shippingCodes) {
            if (!shippingCode.code) continue; // 코드가 없으면 스킵
            
            const min = parseFloat(shippingCode.min) || 0;
            const max = shippingCode.max === null ? Infinity : parseFloat(shippingCode.max);
            
            if (weight >= min && weight < max) {
                console.log(`📦 [Qoo10] 배송비 코드 매칭: ${weight}kg -> ${shippingCode.code} (${min}-${max === Infinity ? '∞' : max}kg)`);
                return shippingCode.code;
            }
        }
        // 매칭되는 범위가 없으면 마지막 코드 사용 (또는 기본값)
        const lastCode = shopConfig.shippingCodes[shopConfig.shippingCodes.length - 1];
        if (lastCode && lastCode.code) {
            console.log(`📦 [Qoo10] 배송비 코드 (범위 외, 마지막 코드 사용): ${weight}kg -> ${lastCode.code}`);
            return lastCode.code;
        }
    }
    
    // 기본값 (기존 로직 유지 - 호환성)
    console.log(`📦 [Qoo10] 배송비 코드 (기본값 사용): ${weight}kg`);
    if (weight >= 1.91) {
        return '806257';  // 대형 1.91kg 이상
    } else if (weight >= 0.9) {
        return '806256';  // 중형 900g~1.9kg
    } else {
        return '806255';  // 소형 900g 미만
    }
}

// KEYWORD_TO_QOO10_CATEGORY + DEFAULT_QOO10_CATEGORY + mapShopeeToQoo10Category

const KEYWORD_TO_QOO10_CATEGORY = {
    // 헤어 관련
    'hair': '320001791',        // ヘア > スタイリング > ヘアカーラー
    'styler': '320001791',      // ヘア > スタイリング > ヘアカーラー
    'dryer': '320001791',       // ヘア > スタイリング > ヘアカーラー
    'curler': '320001791',      // ヘア > スタイリング > ヘアカーラー
    'hair oil': '320001778',    // ヘア > ヘアケア > ヘアオイル
    
    // 스킨케어
    'skin': '320001621',        // スキンケア > 基礎化粧品 > 乳液・クリーム
    'cream': '320001621',       // スキンケア > 基礎化粧品 > 乳液・クリーム
    'lotion': '320001621',      // スキンケア > 基礎化粧品 > 乳液・クリーム
    'serum': '320001623',       // スキンケア > 基礎化粧品 > 美容液
    'essence': '320001623',     // スキンケア > 基礎化粧品 > 美容液
    
    // 메이크업
    'lip': '320001716',         // ポイントメイク > リップメイク > リップクリーム・バーム
    'lipstick': '320001714',    // ポイントメイク > リップメイク > リップティント
    'foundation': '320001663',  // ベースメイク > ファンデーション > クッションファンデーション
    'cushion': '320001663',     // ベースメイク > ファンデーション > クッションファンデーション
    'powder': '320001665',      // ベースメイク > パウダー > ルースパウダー
    'eyeshadow': '320001695',   // ポイントメイク > アイシャドウ > パウダーアイシャドウ
    'shadow': '320001698',      // ポイントメイク > アイシャドウ > アイシャドウパレット
    'cheek': '320001717',       // ポイントメイク > チーク > パウダーチーク
    'blush': '320001717',       // ポイントメイク > チーク > パウダーチーク
    'concealer': '320001658',   // ベースメイク > コンシーラー > パレットコンシーラー
    'brush': '320001725',       // メイク小物 > メイク道具 > メイクブラシ
    'puff': '320001731',        // メイク小物 > メイク道具 > パフ
    'mirror': '320001735',      // メイク小物 > メイク道具 > 手鏡
    
    // 썬케어
    'sun': '320001743',         // UVケア > 日焼け止め > サンクッション
    'sunscreen': '320001743',   // UVケア > 日焼け止め > サンクッション
    'uv': '320001743',          // UVケア > 日焼け止め > サンクッション
    
    // 바디케어
    'hand': '320001763',        // ボディ・ハンド・フットケア > ハンドケア > クリーム・ローション
    'body': '320001754',        // ボディ・ハンド・フットケア > ボディケア > スクラブ
    'scrub': '320001754',       // ボディ・ハンド・フットケア > ボディケア > スクラブ
    
    // 네일
    'nail': '320001821',        // ネイル > ネイルケア・グッズ > 爪切り
    
    // 가방/파우치
    'bag': '300000116',         // バッグ・雑貨 > バッグ > トートバッグ
    'pouch': '300002863',       // バッグ・雑貨 > 財布・ポーチ > ポーチ
    'wallet': '300002164',      // バッグ・雑貨 > 財布・ポーチ > 二つ折り財布
    'backpack': '300002169',    // バッグ・雑貨 > バッグ > リュック・デイパック
    'eco bag': '300002171',     // バッグ・雑貨 > バッグ > エコバッグ
    'handbag': '300000113',     // バッグ・雑貨 > バッグ > ハンドバッグ
    
    // 악세서리
    'keychain': '300002385',    // バッグ・雑貨 > 小物 > キーホルダー
    'keyring': '300002385',     // バッグ・雑貨 > 小物 > キーホルダー
    'hairpin': '300000125',     // バッグ・雑貨 > ヘアアクセサリー > ヘアピン
    'hair band': '300000126',   // バッグ・雑貨 > ヘアアクセサリー > カチューシャ・ヘアバンド
    'scrunchie': '300002180',   // バッグ・雑貨 > ヘアアクセサリー > ヘアゴム・シュシュ
    'umbrella': '300002390',    // バッグ・雑貨 > 傘・日傘 > 折りたたみ傘
    
    // 주방용품
    'kitchen': '300000504',     // キッチン用品 > キッチン雑貨 > その他
    'tumbler': '320001558',     // キッチン用品 > 食器・グラス・カトラリー > タンブラー
    'mug': '300000503',         // キッチン用品 > 食器・グラス・カトラリー > マグカップ・ティーカップ
    'cup': '300000503',         // キッチン用品 > 食器・グラス・カトラリー > マグカップ・ティーカップ
    'bottle': '320000794',      // キッチン用品 > キッチン雑貨 > 水筒・マグボトル
    'lunch': '300003274',       // キッチン用品 > キッチン雑貨 > お弁当箱
    'bento': '300003274',       // キッチン用品 > キッチン雑貨 > お弁当箱
    'chopstick': '320000788',   // キッチン用品 > 食器・グラス・カトラリー > 箸・カトラリー
    'dish': '300000502',        // キッチン用品 > 食器・グラス・カトラリー > 食器
    'plate': '300000502',       // キッチン用品 > 食器・グラス・カトラリー > 食器
    'glass': '320001557',       // キッチン用品 > 食器・グラス・カトラリー > グラス
    'pot': '300002896',         // キッチン用品 > 調理用品 > 鍋
    'coaster': '320000808',     // キッチン用品 > キッチン雑貨 > コースター
    
    // 장난감/피규어
    'toy': '300003125',         // おもちゃ・知育 > ぬいぐるみ・人形 > キャラクターぬいぐるみ
    'figure': '300000698',      // ホビー・コスプレ > コレクション > フィギュア
    'doll': '300000788',        // ホビー・コスプレ > コレクション > キャラクタードール
    'plush': '300003125',       // おもちゃ・知育 > ぬいぐるみ・人形 > キャラクターぬいぐるみ
    'puzzle': '300000456',      // おもちゃ・知育 > パズル > ジグソーパズル
    'block': '300000451',       // おもちゃ・知育 > ブロック > ブロック
    'card': '300003162',        // おもちゃ・知育 > カード・ボードゲーム > カードゲーム
    'sticker': '300003172',     // おもちゃ・知育 > 子供用文房具 > ステッカー・シール
    
    // 문구
    'pen': '300000525',         // 文具 > 文房具 > 筆記具
    'pencil': '300000525',      // 文具 > 文房具 > 筆記具
    'notebook': '320001522',    // 文具 > 文房具 > ノート
    'diary': '300000527',       // 文具 > 手帳・ダイアリー > 手帳
    'stamp': '320000553',       // 文具 > 印鑑・スタンプ > スタンプ
    'case': '300003167',        // おもちゃ・知育 > 子供用文房具 > 筆箱・ペン立て
    
    // 의류
    'shirt': '300002252',       // レディース服 > トップス > Tシャツ・カットソー
    'tshirt': '300002252',      // レディース服 > トップス > Tシャツ・カットソー
    't-shirt': '300002252',     // レディース服 > トップス > Tシャツ・カットソー
    'sock': '300000048',        // 下着・レッグウェア > 靴下・レッグウェア > 靴下
    'socks': '300000048',       // 下着・レッグウェア > 靴下・レッグウェア > 靴下
    
    // 식품
    'food': '300000539',         // 食品 > スイーツ・お菓子 > その他
    'snack': '300000539',       // 食品 > スイーツ・お菓子 > その他
    'candy': '300000539',       // 食品 > スイーツ・お菓子 > その他
    'korean': '300000579',      // 食品 > 韓国食品 > 韓国スイーツ
    'tea': '300000581',         // 食品 > 韓国食品 > 韓国茶
    
    // KPOP
    'kpop': '300002855',        // KPOP > KPOP グッズ・その他 > KPOP グッズ
    'bts': '300002855',         // KPOP > KPOP グッズ・その他 > KPOP グッズ
    'blackpink': '300002855',   // KPOP > KPOP グッズ・その他 > KPOP グッズ
    
    // 건강
    'vitamin': '320002747',     // サプリメント > ビタミン > ビタミンC
    'supplement': '320002854',  // 健康食品・飲料 > 健康食品 > その他健康食品
    'diet': '320002831',        // ダイエット > ダイエットフード > ダイエットお菓子
    
    // 생활용품
    'toothbrush': '300000506',  // 日用品雑貨 > デンタルケア > 歯ブラシ
    'toothpaste': '300000507',  // 日用品雑貨 > デンタルケア > 歯磨き粉
    'blanket': '320000022',     // 寝具・ベッド・マットレス > 毛布・ブランケット・タオルケット > ブランケット
    'fan': '320002068',         // 季節家電 > 扇風機・サーキュレーター > 携帯扇風機
    'travel': '300000709',      // 日用品雑貨 > 生活雑貨 > 旅行用品
    
    // 스포츠
    'golf': '320000286',        // スポーツ > ゴルフ用品 > ヘッドカバー
    
    // 가전
    'led mask': '320002098',    // 美容・健康家電 > フェイスケア家電 > LEDマスク
    'electric': '320002119',    // 美容・健康家電 > デンタルケア家電 > 電動歯ブラシ
    
    // PC
    'laptop': '320002364',      // PC周辺機器・消耗品 > ノートパソコン用アクセサリー > ノートパソコンバッグ・ケース
    'computer': '320002364',    // PC周辺機器・消耗品 > ノートパソコン用アクセサリー > ノートパソコンバッグ・ケース
};

// 기본 카테고리 (매칭 실패시)
const DEFAULT_QOO10_CATEGORY = '300000117'; // バッグ・雑貨 > バッグ > その他

/**
 * 쇼피 카테고리를 큐텐 카테고리로 변환
 * @param {Object} shopeeProduct - 쇼피 상품 데이터
 * @returns {string} 큐텐 카테고리 코드
 */
function mapShopeeToQoo10Category(shopeeProduct) {
    const itemName = (shopeeProduct.item_name || shopeeProduct.name || '').toLowerCase();
    
    console.log('🔍 [Category] 상품명 분석:', itemName);
    
    // 키워드 매칭 (긴 키워드 먼저 체크)
    const sortedKeywords = Object.keys(KEYWORD_TO_QOO10_CATEGORY)
        .sort((a, b) => b.length - a.length);
    
    for (const keyword of sortedKeywords) {
        if (itemName.includes(keyword)) {
            const categoryCode = KEYWORD_TO_QOO10_CATEGORY[keyword];
            console.log(`✅ [Category] 키워드 매칭: "${keyword}" → ${categoryCode}`);
            return categoryCode;
        }
    }
    
    // 매칭 실패 시 기본 카테고리
    console.log(`⚠️ [Category] 매칭 실패, 기본 카테고리 사용: ${DEFAULT_QOO10_CATEGORY}`);
    return DEFAULT_QOO10_CATEGORY;
}
