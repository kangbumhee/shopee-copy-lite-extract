// ========== bg_utils.js (Shopee API, 토큰, 퍼블리시, 가격) ==========

// Lite: Firebase 미사용 시 null 반환
async function syncTokensFromCloud(shopId) { return null; }


const DEFAULT_PARTNER_ID = '2013644';
const DEFAULT_PARTNER_KEY = ''; // options에서 설정


// generateSignature

// 서명 생성 헬퍼 함수 (Shop API용: partner_id + api path + timestamp + access_token + shop_id)
async function generateSignature(partnerId, partnerKey, path, timestamp, accessToken, shopId) {
    const partnerIdStr = String(partnerId);
    const pathStr = String(path);
    const timestampStr = String(timestamp);
    const accessTokenStr = String(accessToken || '');
    const shopIdStr = String(shopId || '');
    const baseString = `${partnerIdStr}${pathStr}${timestampStr}${accessTokenStr}${shopIdStr}`;
    return await generateHMAC(baseString, partnerKey);
}


// generateHMAC

// HMAC 서명 생성 (HMAC-SHA256, hex-encoded lowercase)
async function generateHMAC(message, secret) {
    if (!message || !secret) {
        throw new Error('Message와 Secret은 필수입니다.');
    }

    const messageStr = String(message);
    const secretStr = String(secret);

    const encoder = new TextEncoder();
    const keyData = encoder.encode(secretStr);
    const messageData = encoder.encode(messageStr);

    const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyData,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );

    const signature = await crypto.subtle.sign('HMAC', cryptoKey, messageData);
    const hashArray = Array.from(new Uint8Array(signature));
    const hexSignature = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

    return hexSignature;
}

// getClientSecret

async function getClientSecret() { const r = await chrome.storage.local.get(['partnerKey']); return r.partnerKey || DEFAULT_PARTNER_KEY || ''; }

// getShopInfo

async function getShopInfo(shopId, partnerId, partnerKey, accessToken, environment) {
    try {
        const path = '/api/v2/shop/get_shop_info';
        const timestamp = Math.floor(Date.now() / 1000);

        // 환경별 API 도메인 설정
        const apiHost = environment === 'test'
            ? 'https://partner.test-stable.shopeemobile.com'
            : 'https://partner.shopeemobile.com';

        const signature = await generateSignature(partnerId, partnerKey, path, timestamp, accessToken, shopId);

        const url = `${apiHost}${path}?` +
            `partner_id=${partnerId}` +
            `&timestamp=${timestamp}` +
            `&access_token=${accessToken}` +
            `&shop_id=${shopId}` +
            `&sign=${signature}`;

        const response = await fetch(url, { method: 'GET' });
        const data = await response.json();
        console.log("Get Shop Info Response:", JSON.stringify(data, null, 2));

        // 토큰 에러 감지 및 자동 갱신
        if (data.error && (
            data.error === 'invalid_access_token' || 
            data.error === 'invalid_acceess_token' || // 오타 포함
            data.error === 'error_auth' ||
            (data.message && (
                data.message.includes('Invalid access_token') || 
                data.message.includes('invalid_access_token') ||
                data.message.includes('invalid_acceess_token')
            ))
        )) {
            console.log(`🔄 [getShopInfo] 토큰 만료 감지 - 자동 갱신 시도 (shop_id: ${shopId})`);
            
            // connectedShops에서 해당 샵의 refresh_token 가져오기
            const result = await chrome.storage.local.get(['connectedShops']);
            const shops = result.connectedShops || [];
            const shop = shops.find(s => String(s.shop_id) === String(shopId));
            
            if (!shop || !shop.refresh_token) {
                console.error('❌ [getShopInfo] refresh_token을 찾을 수 없습니다.');
                return null;
            }
            
            // 토큰 갱신 시도
            const refreshResult = await handleRefreshToken({
                shopId: shop.shop_id,
                refreshToken: shop.refresh_token,
                partnerId: shop.partner_id || partnerId,
                partnerKey: shop.partner_key || partnerKey,
                environment: shop.environment || environment,
                mainAccountId: shop.main_account_id,
                merchantId: shop.merchant_id
            });
            
            if (refreshResult && refreshResult.success) {
                console.log('✅ [getShopInfo] 토큰 갱신 성공 - 원래 API 재시도');
                
                // 갱신된 토큰으로 원래 API 재시도
                const newAccessToken = refreshResult.access_token;
                const newTimestamp = Math.floor(Date.now() / 1000);
                const newSignature = await generateSignature(partnerId, partnerKey, path, newTimestamp, newAccessToken, shopId);
                
                const retryUrl = `${apiHost}${path}?` +
                    `partner_id=${partnerId}` +
                    `&timestamp=${newTimestamp}` +
                    `&access_token=${newAccessToken}` +
                    `&shop_id=${shopId}` +
                    `&sign=${newSignature}`;
                
                const retryResponse = await fetch(retryUrl, { method: 'GET' });
                const retryData = await retryResponse.json();
                console.log("Get Shop Info Response (After Refresh):", JSON.stringify(retryData, null, 2));
                
                if (retryData.error) {
                    console.error('❌ [getShopInfo] 토큰 갱신 후에도 API 에러:', retryData);
                    return null;
                }
                
                return {
                    shop_name: retryData.shop_name,
                    region: retryData.region,
                    status: retryData.status
                };
            } else {
                console.error('❌ [getShopInfo] 토큰 갱신 실패:', refreshResult?.error);
                return null;
            }
        }

        if (data.error) {
            console.error('getShopInfo API Error:', data);
            return null;
        }

        return {
            shop_name: data.shop_name,
            region: data.region,
            status: data.status
        };
    } catch (error) {
        console.error('getShopInfo Error:', error);
        return null;
    }
}

// Merchant 정보 가져오기 (merchant_name 등) - CBSC 샵용
async function getMerchantInfo(merchantId, partnerId, partnerKey, accessToken, environment) {

// getMerchantInfo

async function getMerchantInfo(merchantId, partnerId, partnerKey, accessToken, environment) {
    try {
        const path = '/api/v2/merchant/get_merchant_info';
        const timestamp = Math.floor(Date.now() / 1000);

        // 환경별 API 도메인 설정
        const apiHost = environment === 'test'
            ? 'https://partner.test-stable.shopeemobile.com'
            : 'https://partner.shopeemobile.com';

        // Merchant API 서명: partner_id + path + timestamp + access_token + merchant_id
        const merchantIdStr = String(merchantId);
        const partnerIdStr = String(partnerId);
        const timestampStr = String(timestamp);
        const signBaseString = `${partnerIdStr}${path}${timestampStr}${accessToken}${merchantIdStr}`;
        const sign = await generateHMAC(signBaseString, partnerKey);

        const url = `${apiHost}${path}?` +
            `partner_id=${partnerId}` +
            `&timestamp=${timestamp}` +
            `&access_token=${accessToken}` +
            `&merchant_id=${merchantId}` +
            `&sign=${sign}`;

        console.log('🏪 [getMerchantInfo] Requesting merchant info for:', merchantId);

        const response = await fetch(url, { method: 'GET' });
        const data = await response.json();
        console.log("🏪 [getMerchantInfo] Response:", JSON.stringify(data, null, 2));

        if (data.error) {
            console.error('getMerchantInfo API Error:', data);
            return null;
        }

        // 응답에서 merchant_name, merchant_region 등 추출
        return {
            merchant_name: data.response?.merchant_name,
            merchant_region: data.response?.merchant_region,
            is_cnsc: data.response?.is_cnsc,
            is_cb: data.response?.is_cb,
            auth_time: data.response?.auth_time,
            expire_time: data.response?.expire_time,
            is_upgraded_cbsc: data.response?.is_upgraded_cbsc
        };
    } catch (error) {
        console.error('getMerchantInfo Error:', error);
        return null;
    }
}

// 샵 정보 수동 갱신 처리

// ensureValidToken

async function ensureValidToken(shop, forceRefresh = false) {
    console.log('🔍 [ensureValidToken] 시작 - shopId:', shop.shop_id);
    
    // ✅ 1단계: Firebase에서 최신 토큰 확인 (다른 브라우저에서 갱신된 토큰 확인)
    try {
        const cloudShop = await syncTokensFromCloud(shop.shop_id);
        if (cloudShop) {
            // Firebase의 토큰이 더 최신인지 확인
            const cloudLastRefreshed = cloudShop.last_refreshed 
                ? new Date(cloudShop.last_refreshed) 
                : null;
            const localLastRefreshed = shop.last_refreshed 
                ? new Date(shop.last_refreshed) 
                : null;
            
            console.log('📊 [Token Compare] Firebase:', cloudLastRefreshed, 'Local:', localLastRefreshed);
            
            // Firebase 토큰이 더 최신이면 로컬 업데이트
            if (cloudLastRefreshed && (!localLastRefreshed || cloudLastRefreshed > localLastRefreshed)) {
                console.log('☁️ [Token Check] Firebase에 더 최신 토큰 있음. 로컬 업데이트 중...');
                
                // 로컬 shops 배열 업데이트
                const result = await chrome.storage.local.get(['connectedShops']);
                const shops = result.connectedShops || [];
                const shopIndex = shops.findIndex(s => s.shop_id === shop.shop_id);
                if (shopIndex >= 0) {
                    // Firebase 데이터로 업데이트
                    Object.assign(shops[shopIndex], {
                        access_token: cloudShop.access_token,
                        refresh_token: cloudShop.refresh_token,
                        expires_in: cloudShop.expires_in,
                        expire_date_time: cloudShop.expire_date_time,
                        refresh_expire_date_time: cloudShop.refresh_expire_date_time,
                        last_refreshed: cloudShop.last_refreshed
                    });
                    await chrome.storage.local.set({ connectedShops: shops });
                    
                    // 현재 shop 객체도 업데이트
                    shop.access_token = cloudShop.access_token;
                    shop.expire_date_time = cloudShop.expire_date_time;
                    shop.refresh_expire_date_time = cloudShop.refresh_expire_date_time;
                    shop.last_refreshed = cloudShop.last_refreshed;
                }
            }
        }
    } catch (syncError) {
        console.log('⚠️ [Token Check] Firebase 동기화 실패 (계속 진행):', syncError.message);
        // Firebase 동기화 실패해도 계속 진행
    }
    
    // ✅ 2단계: 토큰 만료 검증 (Firebase 동기화 후 최신 데이터 기준)
    // 토큰이나 만료 시간이 없으면 갱신 필요
    if (!shop.access_token || !shop.expire_date_time) {
        console.log('🔄 [Token Check] Missing token or expiry time, refreshing...');
        forceRefresh = true;
    } else {
        // ✅ expire_date_time과 현재 시간을 명확히 비교
        const expireTime = new Date(shop.expire_date_time);
        const now = new Date();
        const timeUntilExpiry = expireTime.getTime() - now.getTime(); // 밀리초 단위
        
        // ✅ 만료 시간 검증 (유효한 날짜인지 확인)
        if (isNaN(expireTime.getTime())) {
            console.error('❌ [Token Check] Invalid expire_date_time:', shop.expire_date_time);
            forceRefresh = true;
        } else {
            const minutesUntilExpiry = Math.round(timeUntilExpiry / 1000 / 60);
            const isExpired = timeUntilExpiry <= 0;
            const isExpiringSoon = timeUntilExpiry <= 5 * 60 * 1000; // 5분 이내
            
            // ✅ 상세 로그 추가
            console.log('🔍 [Token Check] 토큰 만료 체크:', {
                '현재 시간': now.toISOString(),
                '만료 시간': expireTime.toISOString(),
                '남은 시간': `${minutesUntilExpiry}분 (${Math.round(timeUntilExpiry / 1000)}초)`,
                '만료 여부': isExpired ? '✅ 만료됨' : '❌ 유효',
                '5분 이내': isExpiringSoon ? '✅ 예' : '❌ 아니오'
            });
            
            // ✅ dklab 방식: 만료됐거나 5분 이내 만료 예정이면 무조건 갱신
            if (isExpired || isExpiringSoon) {
                console.log(`🔄 [Token Check] Token ${isExpired ? '만료됨' : '만료 임박'} (${minutesUntilExpiry}분), 갱신 필요...`);
                forceRefresh = true;
            } else {
                console.log(`✅ [Token Check] Token 유효 (${minutesUntilExpiry}분 남음)`);
            }
        }
    }
    
    if (forceRefresh) {
        // ✅ dklab 방식: refresh_expire_date_time 확인 (라인 716, 795 참고)
        if (shop.refresh_expire_date_time) {
            const refreshExpireTime = new Date(shop.refresh_expire_date_time);
            if (refreshExpireTime < new Date()) {
                throw new Error('Refresh token expired. Please reconnect the shop.');
            }
        }
        
        if (!shop.refresh_token) {
            throw new Error('Refresh token is missing. Please reconnect the shop.');
        }
        
        const refreshResult = await handleRefreshToken({
            shopId: shop.shop_id,
            partnerId: shop.partner_id || DEFAULT_PARTNER_ID,
            partnerKey: shop.partner_key || DEFAULT_PARTNER_KEY,
            refreshToken: shop.refresh_token,
            environment: shop.environment || 'live',
            mainAccountId: shop.main_account_id,
            merchantId: shop.merchant_id
        });
        
        if (refreshResult && refreshResult.success) {
            // ✅ 로컬 업데이트는 handleRefreshToken에서 이미 처리됨
            // 여기서는 shop 객체만 업데이트
            shop.access_token = refreshResult.access_token;
            shop.expire_date_time = refreshResult.expire_date_time;
            shop.refresh_expire_date_time = refreshResult.refresh_expire_date_time;
            
            return refreshResult.access_token;
        } else {
            throw new Error(`Token refresh failed: ${refreshResult?.error || 'Unknown error'}`);
        }
    }
    
    return shop.access_token;
}

// ✅ KRSC: Merchant API용 토큰 만료 검증 (Shop 토큰과 독립적으로 관리)

// ensureValidMerchantToken

// ✅ KRSC: Merchant API용 토큰 만료 검증 (Shop 토큰과 독립적으로 관리)
async function ensureValidMerchantToken(shop, merchantId, forceRefresh = false) {
    // ✅ KRSC: Merchant 토큰은 Shop 토큰과 독립적이며 별도로 저장되어야 함
    if (!shop.merchant_id || shop.merchant_id.toString() !== merchantId.toString()) {
        throw new Error(`Merchant ID mismatch: shop has ${shop.merchant_id}, requested ${merchantId}`);
    }
    
    // ✅ 1단계: Firebase에서 최신 Merchant 토큰 확인
    try {
        const cloudShop = await syncTokensFromCloud(shop.shop_id);
        if (cloudShop && cloudShop.merchant_access_token) {
            const cloudMerchantLastRefreshed = cloudShop.last_refreshed 
                ? new Date(cloudShop.last_refreshed) 
                : null;
            const localMerchantLastRefreshed = shop.last_refreshed 
                ? new Date(shop.last_refreshed) 
                : null;
            
            // Firebase Merchant 토큰이 더 최신이면 로컬 업데이트
            if (cloudMerchantLastRefreshed && 
                (!localMerchantLastRefreshed || cloudMerchantLastRefreshed > localMerchantLastRefreshed)) {
                console.log('☁️ [Merchant Token Check] Firebase에 더 최신 Merchant 토큰 있음. 로컬 업데이트 중...');
                
                const result = await chrome.storage.local.get(['connectedShops']);
                const shops = result.connectedShops || [];
                const shopIndex = shops.findIndex(s => s.shop_id === shop.shop_id);
                if (shopIndex >= 0) {
                    shops[shopIndex].merchant_access_token = cloudShop.merchant_access_token;
                    shops[shopIndex].merchant_refresh_token = cloudShop.merchant_refresh_token;
                    shops[shopIndex].merchant_expire_date_time = cloudShop.merchant_expire_date_time;
                    shops[shopIndex].merchant_refresh_expire_date_time = cloudShop.merchant_refresh_expire_date_time;
                    shops[shopIndex].last_refreshed = cloudShop.last_refreshed;
                    await chrome.storage.local.set({ connectedShops: shops });
                    
                    // 현재 shop 객체도 업데이트
                    shop.merchant_access_token = cloudShop.merchant_access_token;
                    shop.merchant_expire_date_time = cloudShop.merchant_expire_date_time;
                    shop.merchant_refresh_expire_date_time = cloudShop.merchant_refresh_expire_date_time;
                    shop.last_refreshed = cloudShop.last_refreshed;
                }
            }
        }
    } catch (syncError) {
        console.log('⚠️ [Merchant Token Check] Firebase 동기화 실패 (계속 진행):', syncError.message);
    }
    
    // ✅ 2단계: Merchant 토큰 만료 검증 (Firebase 동기화 후 최신 데이터 기준)
    // Merchant 토큰이나 만료 시간이 없으면 갱신 필요
    if (!shop.merchant_access_token || !shop.merchant_expire_date_time) {
        console.log('🔄 [Merchant Token Check] Missing merchant token or expiry time, refreshing...');
        forceRefresh = true;
    } else {
        const expireTime = new Date(shop.merchant_expire_date_time);
        const now = new Date();
        const timeUntilExpiry = expireTime - now;
        
        // ✅ KRSC: 만료 5분 전이거나 이미 만료된 경우 갱신 (4시간 유효 시간 고려)
        if (timeUntilExpiry <= 5 * 60 * 1000) {
            console.log(`🔄 [Merchant Token Check] Merchant token expires in ${Math.round(timeUntilExpiry / 1000)}s, refreshing...`);
            forceRefresh = true;
        }
    }
    
    if (forceRefresh) {
        // Merchant refresh_token 만료 확인
        if (shop.merchant_refresh_expire_date_time) {
            const refreshExpireTime = new Date(shop.merchant_refresh_expire_date_time);
            if (refreshExpireTime < new Date()) {
                throw new Error('Merchant refresh token expired. Please reconnect the shop.');
            }
        } else if (shop.refresh_expire_date_time) {
            // Fallback: 일반 refresh_expire_date_time 사용
            const refreshExpireTime = new Date(shop.refresh_expire_date_time);
            if (refreshExpireTime < new Date()) {
                throw new Error('Refresh token expired. Please reconnect the shop.');
            }
        }
        
        if (!shop.merchant_refresh_token && !shop.refresh_token) {
            throw new Error('Merchant refresh token is missing. Please reconnect the shop.');
        }
        
        // ✅ KRSC: Merchant 토큰은 merchant_id로 갱신해야 함
        // handleRefreshToken을 merchant_id로 호출하면 자동으로 merchant 토큰도 갱신됨
        const refreshResult = await handleRefreshToken({
            shopId: shop.shop_id, // shop_id는 필수지만, merchantId도 함께 전달
            partnerId: shop.partner_id || DEFAULT_PARTNER_ID,
            partnerKey: shop.partner_key || DEFAULT_PARTNER_KEY,
            refreshToken: shop.merchant_refresh_token || shop.refresh_token,
            environment: shop.environment || 'live',
            mainAccountId: shop.main_account_id,
            merchantId: merchantId // ✅ 중요: merchant_id로 갱신
        });
        
        if (refreshResult && refreshResult.success) {
            // ✅ KRSC: Merchant 토큰은 독립적으로 저장
            // handleRefreshToken 내부에서 이미 merchant 토큰 갱신 및 저장 완료
            // 여기서는 최신 정보 다시 가져오기
            const result = await chrome.storage.local.get(['connectedShops']);
            const shops = result.connectedShops || [];
            const updatedShop = shops.find(s => s.shop_id === shop.shop_id && s.merchant_id === merchantId.toString());
            if (updatedShop && updatedShop.merchant_access_token) {
                shop.merchant_access_token = updatedShop.merchant_access_token;
                shop.merchant_expire_date_time = updatedShop.merchant_expire_date_time;
                shop.merchant_refresh_expire_date_time = updatedShop.merchant_refresh_expire_date_time;
                return updatedShop.merchant_access_token;
            }
            // Fallback: refreshResult의 access_token 사용 (일반 토큰)
            return refreshResult.access_token;
        } else {
            throw new Error(`Merchant token refresh failed: ${refreshResult?.error || 'Unknown error'}`);
        }
    }
    
    return shop.merchant_access_token;
}

// 서명 생성 헬퍼 함수 (Shop API용: partner_id + api path + timestamp + access_token + shop_id)
// 문서에 따른 정확한 순서와 형식
// 서명 생성 헬퍼 함수 (Shop API용: partner_id + api path + timestamp + access_token + shop_id)
async function generateSignature(partnerId, partnerKey, path, timestamp, accessToken, shopId) {

// addGlobalItem

async function addGlobalItem(productData, merchantId, partnerId, partnerKey, accessToken, environment) {
    // ===== 최신 merchant 토큰 가져오기 및 검증 =====
    const storageData = await chrome.storage.local.get(['connectedShops']);
    const connectedShops = storageData.connectedShops || [];
    const merchantShop = connectedShops.find(s => String(s.merchant_id) === String(merchantId));
    
    if (merchantShop) {
        try {
            // ✅ KRSC: Merchant 토큰 만료 검증 및 갱신
            accessToken = await ensureValidMerchantToken(merchantShop, merchantId);
            console.log('✅ [addGlobalItem] Merchant token validated/refreshed');
        } catch (error) {
            // 토큰 검증 실패 시 기존 로직 유지 (fallback)
            if (merchantShop?.merchant_access_token) {
                accessToken = merchantShop.merchant_access_token;
                console.log('⚠️ [addGlobalItem] Token validation failed, using stored token:', error.message);
            } else {
                throw new Error(`Merchant token validation failed: ${error.message}`);
            }
        }
    }
    // ===== 최신 merchant 토큰 가져오기 및 검증 끝 =====
    
    const path = '/api/v2/global_product/add_global_item';

    // 환경별 호스트 설정
    const host = environment === 'test'
        ? 'https://partner.test-stable.shopeemobile.com'
        : 'https://partner.shopeemobile.com';

    const timestamp = Math.floor(Date.now() / 1000);

    const partnerIdStr = String(partnerId);
    const pathStr = String(path);
    const timestampStr = String(timestamp);
    const accessTokenStr = String(accessToken);
    const merchantIdStr = String(merchantId);

    const baseString = `${partnerIdStr}${pathStr}${timestampStr}${accessTokenStr}${merchantIdStr}`;
    const sign = await generateHMAC(baseString, partnerKey);

    // Dimension & Weight 검증 및 기본값 설정
    const dimension = productData.dimension || {};
    const sanitizedDimension = {
        package_length: parseInt(dimension.package_length) || 0,
        package_width: parseInt(dimension.package_width) || 0,
        package_height: parseInt(dimension.package_height) || 0
    };

    // 이름 정규화 (특수 공백 제거 등)
    let sanitizedItemName = productData.item_name ? productData.item_name.replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ').trim() : '';

    // 이름 길이 제한 (100자)
    if (sanitizedItemName.length > 100) {
        sanitizedItemName = sanitizedItemName.substring(0, 100);
    }

    // [DEBUG] Log the name
    console.log(`[DEBUG] addGlobalItem - Original Name: "${productData.item_name}", Sanitized: "${sanitizedItemName}"`);

    // Payload 명시적 구성 (불필요한 필드 제거 및 필수 필드 보장)
    
    // attribute_list 원본 구조 그대로 사용 (필터링하지 않음)
    let filteredAttributeList = [];
    if (productData.attribute_list && Array.isArray(productData.attribute_list)) {
        filteredAttributeList = productData.attribute_list
            .filter(attr => {
                // null, undefined, attribute_id 없음만 제거
                if (!attr || !attr.attribute_id) return false;
                
                // attribute_value_list가 있고 길이가 0보다 크면 유지
                if (attr.attribute_value_list && Array.isArray(attr.attribute_value_list) && attr.attribute_value_list.length > 0) {
                    return true;
                }
                
                // attribute_value_list가 없거나 비어있으면 제거
                console.log(`⚠️ [addGlobalItem] 속성 제거: attribute_id=${attr.attribute_id}, attribute_value_list가 비어있음`);
                return false;
            })
            .map(attr => {
                // 원본 구조 그대로 유지
                return {
                    attribute_id: attr.attribute_id,
                    original_attribute_name: attr.original_attribute_name,
                    attribute_value_list: attr.attribute_value_list
                };
            });
        
        console.log(`🔍 [addGlobalItem] attribute_list 필터링: ${productData.attribute_list.length}개 → ${filteredAttributeList.length}개 (원본 구조 유지)`);
    }
    
    let globalPayload = {
        global_item_name: sanitizedItemName, // item_name -> global_item_name (Verified Shopee API v2 spec)
        // name/item_name removed to avoid API confusion
        category_id: productData.category_id,
        original_price: productData.original_price,
        weight: parseFloat(productData.weight) || 0,
        image: productData.image,
        item_status: 'NORMAL',
        attribute_list: filteredAttributeList, // 필터링된 attribute_list 사용
        logistic_info: productData.logistic_info || [],
        brand: productData.brand,
        // ★ seller_stock이 있으면 포함 (유효한 location_id가 있는 경우에만)
        ...(productData.seller_stock && productData.seller_stock.length > 0 && productData.seller_stock[0].location_id ? {
            seller_stock: productData.seller_stock.map(s => ({
                location_id: s.location_id,
                stock: s.stock || 999
            }))
        } : {})
    };

    // Dimension 처리
    if (sanitizedDimension.package_length > 0 || sanitizedDimension.package_width > 0 || sanitizedDimension.package_height > 0) {
        globalPayload.dimension = sanitizedDimension;
    }

    // Pre-order 처리 (DTS 1일 강제 설정)
    globalPayload.pre_order = {
        is_pre_order: false,
        days_to_ship: 1
    };
    // days_to_ship 탑레벨에도 추가 (호환성 위해)
    globalPayload.days_to_ship = 1;

    // Description 처리
    if (productData.description_type === 'extended' && productData.description_info) {
        globalPayload.description_type = 'extended';
        globalPayload.description_info = productData.description_info;
        globalPayload.description = productData.description || 'Product Description';
    } else {
        globalPayload.description_type = 'normal';
        globalPayload.description = productData.description || '';
    }

    // Item SKU (Optional)
    // Item SKU (Optional)
    if (productData.item_sku) {
        globalPayload.item_sku = productData.item_sku;
        globalPayload.global_item_sku = productData.item_sku; // [NEW] Global SKU 추가
    }

    // Condition (Optional)
    if (productData.condition) {
        globalPayload.condition = productData.condition;
    }

    // Variation 처리 - 유효한 tier_variation인지 확인 (이름이 비어있으면 단일 상품)
    const hasValidVariation = productData.tier_variation && 
        productData.tier_variation.length > 0 && 
        productData.tier_variation[0].name && 
        productData.tier_variation[0].name.trim() !== '';
    
    if (hasValidVariation) {
        // tier_variation 구조 정규화
        console.log('🔍 [DEBUG] Processing tier_variation for Global Item:', JSON.stringify(productData.tier_variation, null, 2));

        globalPayload.tier_variation = productData.tier_variation.map((tier, index) => {
            console.log(`  - Processing Tier ${index}:`, tier.name);

            return {
                name: tier.name,
                option_list: tier.option_list.map((opt, optIndex) => {
                    let optionValue = '';
                    let optionImage = null;

                    if (typeof opt === 'string') {
                        optionValue = opt;
                    } else if (typeof opt === 'object') {
                        // 다양한 필드에서 옵션 값 추출 시도
                        optionValue = opt.option || opt.original_option_name || opt.name || opt.label || opt.value || '';
                        optionImage = opt.image || null;
                    }

                    if (!optionValue) {
                        console.warn(`⚠️ [WARNING] Option value is empty for Tier ${index}, Option ${optIndex}`, opt);
                        optionValue = `Option ${optIndex + 1}`; // Fallback
                    }

                    console.log(`    - Option ${optIndex}: "${optionValue}" (Image: ${optionImage ? 'Yes' : 'No'})`);

                    const optionObj = { option: optionValue };
                    if (optionImage) {
                        optionObj.image = optionImage;
                    }
                    return optionObj;
                })
            };
        });

        // model 데이터가 있는 경우에만 global_model 생성 (seller_stock 포함)
        if (productData.model && Array.isArray(productData.model) && productData.model.length > 0) {
            globalPayload.global_model = productData.model.map(m => {
                const rawPrice = m.original_price || m.price_info?.original_price || 2;
                const modelData = {
                    tier_index: m.tier_index,
                    original_price: Math.max(rawPrice, 2),  // ★ 최소 가격 2 보장
                    global_model_sku: m.model_sku || m.global_model_sku || ''
                };
                // ★ seller_stock이 있으면 포함 (normal_stock 필드 추가)
                if (m.seller_stock && Array.isArray(m.seller_stock) && m.seller_stock.length > 0) {
                    modelData.seller_stock = m.seller_stock.map(s => ({
                        location_id: s.location_id,
                        stock: s.stock || 999
                    }));
                }
                return modelData;
            });
        } else if (productData.global_model && Array.isArray(productData.global_model) && productData.global_model.length > 0) {
            // global_model이 이미 있는 경우 (글로벌 모델 정보에서 가져온 경우)
            globalPayload.global_model = productData.global_model.map(gm => {
                const rawPrice = gm.price_info?.original_price || gm.original_price || 2;
                const modelData = {
                    tier_index: gm.tier_index,
                    original_price: Math.max(rawPrice, 2),  // ★ 최소 가격 2 보장
                    global_model_sku: gm.global_model_sku || ''
                };
                // ★ seller_stock이 있으면 포함
                if (gm.seller_stock && Array.isArray(gm.seller_stock) && gm.seller_stock.length > 0) {
                    modelData.seller_stock = gm.seller_stock.map(s => ({
                        location_id: s.location_id,
                        stock: s.stock || 999
                    }));
                }
                return modelData;
            });
        } else {
            console.warn('⚠️ [addGlobalItem] model 데이터가 없습니다. tier_variation만 있는 상품입니다.');
        }
    } else {
        // 단일 상품 (옵션 없음) - original_price 설정
        console.log('📦 [addGlobalItem] 단일 상품 (옵션 없음)');
        // ★ price_info가 배열일 수도 있음
        const priceInfoValue = Array.isArray(productData.price_info) 
            ? productData.price_info[0]?.original_price 
            : productData.price_info?.original_price || productData.price_info?.current_price;
        let singlePrice = productData.original_price || priceInfoValue || 2;  // 기본값 2
        // ★ 최소 가격 2 보장 (쇼피 최소 가격 제한)
        globalPayload.original_price = Math.max(singlePrice, 2);
        console.log(`📦 [addGlobalItem] 단일 상품 가격: ${globalPayload.original_price} (원본: ${productData.original_price}, priceInfoValue: ${priceInfoValue})`);
    }

    // 유효성 검사
    if (!globalPayload.global_item_name) {
        console.error('❌ addGlobalItem: global_item_name is missing!', productData);
        throw new Error('Product Name (global_item_name) is missing in the payload construction.');
    }

    const url = `${host}${path}?partner_id=${partnerId}&timestamp=${timestamp}&access_token=${accessToken}&merchant_id=${merchantId}&sign=${sign}`;

    console.log('Global Product Add Request Payload:', JSON.stringify(globalPayload, null, 2));

    let response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(globalPayload)
    });

    let result = await response.json();
    console.log('🔍 [DEBUG] addGlobalItem Response:', JSON.stringify(result, null, 2));
    console.log('🔍 [DEBUG] addGlobalItem Response Summary:', {
        hasError: !!result.error,
        errorMessage: result.error_msg || result.message,
        hasResponse: !!result.response,
        globalItemId: result.response?.global_item_id
    });

    // 일반적인 필수 속성의 기본값 매핑 (getAttributes API 권한이 없을 때 사용)
    const defaultAttributeValues = {
        100167: { value_id: 0, original_value_name: 'Short' },      // Socks Length - Short
        100243: { value_id: 0, original_value_name: 'Crew' },       // Socks Type - Crew
        100010: { value_id: 0, original_value_name: 'Unisex' },     // Gender - Unisex
        100011: { value_id: 0, original_value_name: 'Adult' },      // Age Group - Adult
        // 필요시 추가
    };
    
    // 속성 이름별 기본값 매핑
    const defaultValuesByName = {
        "Gaming Focused": "No",
        "Warranty Type": "No Warranty",
        "Custom Product": "No"
    };

    // 필수 속성 누락 에러 처리 (Retry Logic - 최대 5번까지 재시도)
    let retryCount = 0;
    const maxRetries = 5;
    
    while (result.error && result.message && result.message.includes('Attribute') && result.message.includes('mandatory') && retryCount < maxRetries) {
        retryCount++;
        console.log(`⚠️ [Retry ${retryCount}/${maxRetries}] Mandatory attribute missing. Attempting to fix...`, result.message);

        // 다양한 에러 메시지 패턴 지원: "Attribute "X" is mandatory" 또는 "Attribute "X" is mandatory required"
        const match = result.message.match(/Attribute "(.*?)" is mandatory(?: required)?/);
        
        // debug_message에서 모든 필수 속성 ID 추출 (한 번에 여러 개)
        let missingAttrs = [];
        if (result.debug_message) {
            const attrIdMatches = [...result.debug_message.matchAll(/Attribute is mandatory: id: (\d+), name: ([^"}\]]+)/g)];
            missingAttrs = attrIdMatches.map(match => ({
                id: parseInt(match[1]),
                name: match[2].trim()
            }));
            
            if (missingAttrs.length === 0) {
                // 기존 방식으로 단일 속성 ID 추출 시도 (하위 호환성)
            const debugMatch = result.debug_message.match(/id:\s*(\d+)/i);
            if (debugMatch && debugMatch[1]) {
                    missingAttrs = [{
                        id: parseInt(debugMatch[1]),
                        name: 'Unknown'
                    }];
            }
        }
        
            if (missingAttrs.length > 0) {
                console.log(`🔍 [Retry ${retryCount}] Found ${missingAttrs.length} missing attributes from debug_message:`, JSON.stringify(missingAttrs, null, 2));
                
                // 모든 누락된 속성을 한 번에 추가
                    if (!globalPayload.attribute_list) globalPayload.attribute_list = [];
                    
                for (const attr of missingAttrs) {
                    // 이미 추가되어 있는지 확인
                    const existingAttrIndex = globalPayload.attribute_list.findIndex(a => a.attribute_id === attr.id);
                    if (existingAttrIndex === -1) {
                        // 속성 이름 기반 기본값 확인
                        const defaultValueByName = defaultValuesByName[attr.name];
                        let defaultValue;
                        
                        if (defaultValueByName) {
                            defaultValue = { 
                                value_id: 0, 
                                original_value_name: defaultValueByName 
                            };
                        } else {
                            // 속성 ID 기반 기본값 확인
                            defaultValue = defaultAttributeValues[attr.id] || { 
                                value_id: 0, 
                                original_value_name: 'N/A' 
                            };
                        }
                        
                        globalPayload.attribute_list.push({
                            attribute_id: attr.id,
                            attribute_value_list: [{
                                value_id: defaultValue.value_id,
                                original_value_name: defaultValue.original_value_name,
                                value_unit: defaultValue.value_unit || ''
                            }]
                        });
                        
                        console.log(`🔄 [Retry ${retryCount}] Added attribute ${attr.id} (${attr.name}) with default value (${defaultValue.original_value_name})`);
                    } else {
                        console.log(`⚠️ [Retry ${retryCount}] Attribute ${attr.id} (${attr.name}) already exists in list`);
                    }
                }
                
                // 재시도
                const retryResponse = await fetch(url, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(globalPayload)
                        });
                const retryResult = await retryResponse.json();
                console.log(`🔍 [Retry ${retryCount}] Response after adding all missing attributes:`, JSON.stringify(retryResult, null, 2));
                        
                        // 성공하면 루프 종료
                if (retryResult.response && retryResult.response.global_item_id) {
                    console.log(`✅ [Retry ${retryCount}] Success! All missing attributes added.`);
                    result = retryResult;
                            break;
                        }
                
                // 여전히 에러가 있으면 계속 루프
                if (retryResult.error && retryResult.message && retryResult.message.includes('Attribute') && retryResult.message.includes('mandatory')) {
                    result = retryResult;
                    continue; // 다음 재시도로
                } else {
                    result = retryResult;
                    break; // 다른 에러이면 종료
                }
            }
        }
        
        if (match && match[1]) {
            const missingAttributeName = match[1];
            console.log(`🔍 [Retry ${retryCount}] Missing Attribute Name: "${missingAttributeName}"`);

            const targetShopId = productData.targetShopId; // productData에서 참조 (payload에는 없음)

            if (targetShopId) {
                const attributes = await getAttributes(partnerId, partnerKey, accessToken, targetShopId, productData.category_id, 'en', environment);

                if (attributes && attributes.length > 0) {
                    console.log(`🔍 [Retry ${retryCount}] Found ${attributes.length} attributes. Searching for: "${missingAttributeName}"`);
                    
                    // 더 유연한 속성 이름 매칭 (정확 일치, 대소문자 무시, 부분 일치)
                    const normalizeName = (name) => name.toLowerCase().trim().replace(/\s+/g, ' ');
                    const searchName = normalizeName(missingAttributeName);
                    
                    let targetAttr = attributes.find(a => {
                        const attrName = normalizeName(a.original_attribute_name || '');
                        return attrName === searchName || 
                               attrName.includes(searchName) || 
                               searchName.includes(attrName);
                    });

                    // 여전히 찾지 못한 경우, 필수 속성 중에서 찾기
                    if (!targetAttr) {
                        console.log(`⚠️ [Retry ${retryCount}] Attribute not found by name. Available attributes:`, 
                            attributes.map(a => `${a.original_attribute_name} (mandatory: ${a.is_mandatory})`).join(', '));
                        
                        // 필수 속성 중에서 찾기 (아직 추가되지 않은 것)
                        const existingAttrIds = (globalPayload.attribute_list || []).map(a => a.attribute_id);
                        targetAttr = attributes.find(a => 
                            a.is_mandatory === true && !existingAttrIds.includes(a.attribute_id)
                        );
                        if (targetAttr) {
                            console.log(`🔍 [Retry ${retryCount}] Using first unadded mandatory attribute: ${targetAttr.original_attribute_name}`);
                        }
                    }

                    if (targetAttr) {
                        let defaultValue = { value_id: 0, original_value_name: 'N/A' };

                        if (targetAttr.attribute_value_list && targetAttr.attribute_value_list.length > 0) {
                            // 안전한 값 찾기 (no, none, n/a 등)
                            const safeValue = targetAttr.attribute_value_list.find(v =>
                                /no|none|n\/a|not|free|not applicable|not specified|unknown|other/i.test(v.original_value_name)
                            );
                            defaultValue = safeValue || targetAttr.attribute_value_list[0];
                            console.log(`🔍 [Retry ${retryCount}] Selected default value: ${defaultValue.original_value_name} (ID: ${defaultValue.value_id})`);
                        } else {
                            // attribute_value_list가 없는 경우, 기본값 매핑에서 찾기
                            const defaultAttrValue = defaultAttributeValues[targetAttr.attribute_id];
                            if (defaultAttrValue) {
                                defaultValue = defaultAttrValue;
                                console.log(`🔍 [Retry ${retryCount}] Using hardcoded default value: ${defaultValue.original_value_name} (ID: ${defaultValue.value_id})`);
                            } else {
                                console.warn(`⚠️ [Retry ${retryCount}] No attribute values available and no hardcoded default, using N/A`);
                            }
                        }

                        if (!globalPayload.attribute_list) globalPayload.attribute_list = [];

                        const existingAttrIndex = globalPayload.attribute_list.findIndex(a => a.attribute_id === targetAttr.attribute_id);
                        if (existingAttrIndex !== -1) {
                            globalPayload.attribute_list[existingAttrIndex] = {
                                attribute_id: targetAttr.attribute_id,
                                attribute_value_list: [
                                    {
                                        value_id: defaultValue.value_id,
                                        original_value_name: defaultValue.original_value_name,
                                        value_unit: defaultValue.value_unit || ''
                                    }
                                ]
                            };
                            console.log(`🔄 [Retry ${retryCount}] Updated existing attribute in list (index: ${existingAttrIndex})`);
                        } else {
                            globalPayload.attribute_list.push({
                                attribute_id: targetAttr.attribute_id,
                                attribute_value_list: [
                                    {
                                        value_id: defaultValue.value_id,
                                        original_value_name: defaultValue.original_value_name,
                                        value_unit: defaultValue.value_unit || ''
                                    }
                                ]
                            });
                            console.log(`🔄 [Retry ${retryCount}] Added new attribute to list`);
                        }

                        console.log(`🔄 [Retry ${retryCount}] Retrying with added attribute:`, JSON.stringify({
                            attribute_id: targetAttr.attribute_id,
                            attribute_name: targetAttr.original_attribute_name,
                            value: defaultValue
                        }, null, 2));

                        response = await fetch(url, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(globalPayload)
                        });
                        result = await response.json();
                        console.log(`🔍 [Retry ${retryCount}] Retry response:`, JSON.stringify(result, null, 2));
                        
                        // 성공하면 루프 종료
                        if (!result.error || !result.message || !result.message.includes('Attribute') || !result.message.includes('mandatory')) {
                            console.log(`✅ [Retry ${retryCount}] Success! No more mandatory attribute errors.`);
                            break;
                        }
                    } else {
                        console.error(`❌ [Retry ${retryCount}] Could not find attribute "${missingAttributeName}" in category attributes.`);
                        console.error('Available attributes:', JSON.stringify(attributes.map(a => ({
                            id: a.attribute_id,
                            name: a.original_attribute_name,
                            mandatory: a.is_mandatory
                        })), null, 2));
                        
                        // 속성을 찾지 못했지만, 모든 필수 속성을 추가해보기
                        const existingAttrIds = (globalPayload.attribute_list || []).map(a => a.attribute_id);
                        const missingMandatoryAttrs = attributes.filter(a => 
                            a.is_mandatory === true && !existingAttrIds.includes(a.attribute_id)
                        );
                        
                        if (missingMandatoryAttrs.length > 0) {
                            console.log(`🔄 [Retry ${retryCount}] Adding ${missingMandatoryAttrs.length} missing mandatory attributes...`);
                            if (!globalPayload.attribute_list) globalPayload.attribute_list = [];
                            
                            missingMandatoryAttrs.forEach(attr => {
                                const defaultValue = attr.attribute_value_list && attr.attribute_value_list.length > 0
                                    ? attr.attribute_value_list[0]
                                    : { value_id: 0, original_value_name: 'N/A' };
                                
                                globalPayload.attribute_list.push({
                                    attribute_id: attr.attribute_id,
                                    attribute_value_list: [{
                                        value_id: defaultValue.value_id,
                                        original_value_name: defaultValue.original_value_name,
                                        value_unit: defaultValue.value_unit || ''
                                    }]
                                });
                            });
                            
                            console.log(`🔄 [Retry ${retryCount}] Retrying with all mandatory attributes...`);
                            response = await fetch(url, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify(globalPayload)
                            });
                            result = await response.json();
                            console.log(`🔍 [Retry ${retryCount}] Retry response:`, JSON.stringify(result, null, 2));
                        } else {
                            // 더 이상 추가할 필수 속성이 없으면 루프 종료
                            console.error(`❌ [Retry ${retryCount}] No more mandatory attributes to add. Stopping retry.`);
                            break;
                        }
                    }
                } else {
                    console.error(`❌ [Retry ${retryCount}] Failed to fetch attributes or attributes list is empty`);
                    break;
                }
            } else {
                console.error(`❌ [Retry ${retryCount}] targetShopId is missing from productData`);
                break;
            }
        } else {
            // 에러 메시지 패턴이 맞지 않으면 루프 종료
            console.error(`❌ [Retry ${retryCount}] Could not parse error message:`, result.message);
            break;
        }
    }

    return result;
}

// ===============================
// v2.global_product.init_tier_variation
// 글로벌 상품 옵션 초기화 (강제 생성)
// ===============================
async function initTierVariation(globalItemId, productData, merchantId, partnerId, partnerKey, accessToken, environment) {

// initTierVariation

async function initTierVariation(globalItemId, productData, merchantId, partnerId, partnerKey, accessToken, environment) {
    try {
        // ===== 최신 merchant 토큰 가져오기 및 검증 =====
        const storageData = await chrome.storage.local.get(['connectedShops']);
        const connectedShops = storageData.connectedShops || [];
        const merchantShop = connectedShops.find(s => String(s.merchant_id) === String(merchantId));
        
        if (merchantShop) {
            try {
                // ✅ KRSC: Merchant 토큰 만료 검증 및 갱신
                accessToken = await ensureValidMerchantToken(merchantShop, merchantId);
                console.log('✅ [initTierVariation] Merchant token validated/refreshed');
            } catch (error) {
                // 토큰 검증 실패 시 기존 로직 유지 (fallback)
                if (merchantShop?.merchant_access_token) {
                    accessToken = merchantShop.merchant_access_token;
                    console.log('⚠️ [initTierVariation] Token validation failed, using stored token:', error.message);
                } else {
                    throw new Error(`Merchant token validation failed: ${error.message}`);
                }
            }
        }
        // ===== 최신 merchant 토큰 가져오기 및 검증 끝 =====
        
        const path = '/api/v2/global_product/init_tier_variation';

        // 환경별 호스트 설정
        const host = environment === 'test'
            ? 'https://partner.test-stable.shopeemobile.com'
            : 'https://partner.shopeemobile.com';

        const timestamp = Math.floor(Date.now() / 1000);

        const partnerIdStr = String(partnerId);
        const pathStr = String(path);
        const timestampStr = String(timestamp);
        const accessTokenStr = String(accessToken);
        const merchantIdStr = String(merchantId);

        const baseString = `${partnerIdStr}${pathStr}${timestampStr}${accessTokenStr}${merchantIdStr}`;
        const sign = await generateHMAC(baseString, partnerKey);

        // Payload 구성 (addGlobalItem과 동일한 로직 사용)
        const tierVariation = productData.tier_variation.map((tier, index) => {
            return {
                name: tier.name,
                option_list: tier.option_list.map((opt, optIndex) => {
                    let optionValue = '';
                    let optionImage = null;

                    if (typeof opt === 'string') {
                        optionValue = opt;
                    } else if (typeof opt === 'object') {
                        optionValue = opt.option || opt.original_option_name || opt.name || opt.label || opt.value || '';
                        optionImage = opt.image || null;
                    }

                    if (!optionValue) {
                        optionValue = `Option ${optIndex + 1}`;
                    }

                    const optionObj = { option: optionValue };
                    if (optionImage) {
                        optionObj.image = optionImage;
                    }
                    return optionObj;
                })
            };
        });

        const globalModel = productData.model.map(m => ({
            tier_index: m.tier_index,
            original_price: m.original_price,
            global_model_sku: m.model_sku, // [FIX] model_sku -> global_model_sku
            seller_stock: m.seller_stock.map(s => ({
                location_id: s.location_id,
                stock: s.stock,
                normal_stock: s.stock
            }))
        }));

        const payload = {
            global_item_id: globalItemId,
            tier_variation: tierVariation,
            global_model: globalModel
        };

        console.log('📦 [initTierVariation] Payload:', JSON.stringify(payload, null, 2));

        const url = `${host}${path}?partner_id=${partnerId}&timestamp=${timestamp}&access_token=${accessToken}&merchant_id=${merchantId}&sign=${sign}`;

        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const data = await response.json();
        console.log('📦 [initTierVariation] Response:', JSON.stringify(data, null, 2));

        if (data.error) {
            return {
                success: false,
                error: data.message || data.error,
                raw: data
            };
        }

        return {
            success: true,
            response: data.response
        };

    } catch (error) {
        console.error('❌ [initTierVariation] Error:', error);
        return {
            success: false,
            error: error.message
        };
    }
}

// ===============================
// v2.global_product.get_global_item_id
// 지역 상품 item_id → 글로벌 상품 global_item_id 조회 (독립 함수)
// ===============================
async function getGlobalItemId({ merchantId, shopId, partnerId, partnerKey, accessToken, environment, itemIdList }) {

// getGlobalModelList

async function getGlobalModelList({ merchantId, shopId, partnerId, partnerKey, accessToken, environment, globalItemId, pageNo = 1, pageSize = 50 }) {
    // ===== 최신 merchant 토큰 가져오기 및 검증 =====
    const storageData = await chrome.storage.local.get(['connectedShops']);
    const connectedShops = storageData.connectedShops || [];
    const merchantShop = connectedShops.find(s => String(s.merchant_id) === String(merchantId));
    
    if (merchantShop) {
        try {
            // ✅ KRSC: Merchant 토큰 만료 검증 및 갱신
            accessToken = await ensureValidMerchantToken(merchantShop, merchantId);
            console.log('✅ [getGlobalModelList] Merchant token validated/refreshed');
        } catch (error) {
            // 토큰 검증 실패 시 기존 로직 유지 (fallback)
            if (merchantShop?.merchant_access_token) {
                accessToken = merchantShop.merchant_access_token;
                console.log('⚠️ [getGlobalModelList] Token validation failed, using stored token:', error.message);
            } else {
                throw new Error(`Merchant token validation failed: ${error.message}`);
            }
        }
    }
    // ===== 최신 merchant 토큰 가져오기 및 검증 끝 =====
    try {
        // 환경별 호스트 설정
        const host = environment === 'test'
            ? 'https://partner.test-stable.shopeemobile.com'
            : 'https://partner.shopeemobile.com';

        const path = '/api/v2/global_product/get_global_model_list';
        const timestamp = Math.floor(Date.now() / 1000);

        // 1. 기본 서명 생성: partner_id + path + timestamp + access_token + merchant_id
        let baseString = `${partnerId}${path}${timestamp}${accessToken}${merchantId}`;
        let sign = await generateHMAC(baseString, partnerKey);

        // URL 구성
        let url = `${host}${path}?` +
            `partner_id=${partnerId}` +
            `&timestamp=${timestamp}` +
            `&access_token=${accessToken}` +
            `&merchant_id=${merchantId}` +
            `&sign=${sign}` +
            `&global_item_id=${globalItemId}`;

        // 페이지네이션 파라미터 (선택)
        if (pageNo && pageNo > 1) {
            url += `&page_no=${pageNo}`;
        }
        if (pageSize && pageSize !== 50) {
            url += `&page_size=${pageSize}`;
        }

        console.log('🌐 [getGlobalModelList] API 호출:', {
            globalItemId,
            merchantId,
            shopId,
            pageNo,
            pageSize
        });

        let response = await fetch(url, { method: 'GET' });
        let data = await response.json();

        console.log('🌐 [getGlobalModelList] 응답:', JSON.stringify(data, null, 2));

        // 에러 체크
        if (data.error) {
            let errorMessage = data.message || data.error;

            // 권한 오류 시 사용자 친화적 메시지 제공
            if (data.error === "invalid_access_token" || errorMessage.includes("Invalid access_token")) {
                errorMessage = "글로벌 상품 수정 권한이 없습니다. 메인 계정(Main Account)으로 샵을 다시 연결해 주세요.";
            }

            return {
                success: false,
                error: errorMessage,
                raw: data
            };
        }

        // 성공 시 global_model 또는 global_model_list 반환
        const globalModels = data.response?.global_model || data.response?.global_model_list || [];

        if (Array.isArray(globalModels) && globalModels.length > 0) {
            return {
                success: true,
                globalModelList: globalModels,
                tierVariation: data.response?.tier_variation || [],
                // 페이지네이션 정보 (있는 경우)
                hasMore: data.response.has_next_page || false,
                raw: data
            };
        }

        // global_model이 없는 경우 (단일 상품일 수 있음)
        return {
            success: true,
            globalModelList: [],
            tierVariation: data.response?.tier_variation || [],
            raw: data
        };

    } catch (err) {
        console.error('🌐 [getGlobalModelList] 오류:', err);
        return {
            success: false,
            error: err.message || '알 수 없는 오류'
        };
    }
}

// getGlobalItemInfo

async function getGlobalItemInfo({ merchantId, partnerId, partnerKey, accessToken, environment, globalItemId }) {
    // ===== 최신 merchant 토큰 가져오기 및 검증 =====
    const storageData = await chrome.storage.local.get(['connectedShops']);
    const connectedShops = storageData.connectedShops || [];
    const merchantShop = connectedShops.find(s => String(s.merchant_id) === String(merchantId));
    
    if (merchantShop) {
        try {
            // ✅ KRSC: Merchant 토큰 만료 검증 및 갱신
            accessToken = await ensureValidMerchantToken(merchantShop, merchantId);
            console.log('✅ [getGlobalItemInfo] Merchant token validated/refreshed');
        } catch (error) {
            // 토큰 검증 실패 시 기존 로직 유지 (fallback)
            if (merchantShop?.merchant_access_token) {
                accessToken = merchantShop.merchant_access_token;
                console.log('⚠️ [getGlobalItemInfo] Token validation failed, using stored token:', error.message);
            } else {
                throw new Error(`Merchant token validation failed: ${error.message}`);
            }
        }
    }
    // ===== 최신 merchant 토큰 가져오기 및 검증 끝 =====
    
    try {
        console.log('🔍 [getGlobalItemInfo] 시작:', { merchantId, globalItemId });

        if (!globalItemId) {
            console.error('❌ [getGlobalItemInfo] globalItemId가 없습니다!');
            return { success: false, error: 'globalItemId가 없습니다' };
        }

        const host = environment === 'test'
            ? 'https://partner.test-stable.shopeemobile.com'
            : 'https://partner.shopeemobile.com';

        const path = '/api/v2/global_product/get_global_item_info';
        const timestamp = Math.floor(Date.now() / 1000);

        const baseString = `${partnerId}${path}${timestamp}${accessToken}${merchantId}`;
        const sign = await generateHMAC(baseString, partnerKey);

        const url = `${host}${path}?` +
            `partner_id=${partnerId}` +
            `&timestamp=${timestamp}` +
            `&access_token=${accessToken}` +
            `&merchant_id=${merchantId}` +
            `&sign=${sign}` +
            `&global_item_id_list=${globalItemId}`;  // global_item_id_list로 수정

        console.log('🔍 [getGlobalItemInfo] API 호출...');

        const response = await fetch(url, { method: 'GET' });
        const data = await response.json();

        console.log('🔍 [getGlobalItemInfo] API 응답:', JSON.stringify(data, null, 2));

        if (data.error) {
            console.error('❌ [getGlobalItemInfo] API 오류:', data.error, data.message);
            return { success: false, error: data.message || data.error };
        }

        const itemInfo = data.response;

        // item_list 또는 global_item_list 확인 (API 버전에 따라 다를 수 있음)
        let itemList = [];
        let globalItemData = null;  // 글로벌 아이템 전체 데이터
        
        if (itemInfo && itemInfo.global_item_list && itemInfo.global_item_list.length > 0) {
            // 글로벌 아이템 데이터 추출
            globalItemData = itemInfo.global_item_list.find(gi => String(gi.global_item_id) === String(globalItemId));
            if (!globalItemData) {
                globalItemData = itemInfo.global_item_list[0];  // 첫 번째 아이템 사용
            }
            
            if (globalItemData && globalItemData.item_list) {
                itemList = globalItemData.item_list;
            }
            
            console.log('🔍 [getGlobalItemInfo] 글로벌 아이템 데이터:', {
                global_item_id: globalItemData?.global_item_id,
                price_info: globalItemData?.price_info,
                stock_info_v2: globalItemData?.stock_info_v2,
                has_item_list: !!globalItemData?.item_list
            });
        } else if (itemInfo && itemInfo.item_list && itemInfo.item_list.length > 0) {
            itemList = itemInfo.item_list;
        }

        console.log('🔍 [getGlobalItemInfo] 찾은 아이템 목록:', itemList.map(i => ({ shop_id: i.shop_id, item_id: i.item_id })));

        return {
            success: true,
            itemList: itemList,
            globalItemData: globalItemData,  // 글로벌 아이템 전체 데이터 (price_info, stock_info_v2 포함)
            raw: data
        };

    } catch (error) {
        console.error('❌ [getGlobalItemInfo] Error:', error);
        return { success: false, error: error.message };
    }

// getPublishableShop

async function getPublishableShop({ merchantId, partnerId, partnerKey, accessToken, environment, globalItemId }) {
    // ===== 최신 merchant 토큰 가져오기 및 검증 =====
    const storageData = await chrome.storage.local.get(['connectedShops']);
    const connectedShops = storageData.connectedShops || [];
    const merchantShop = connectedShops.find(s => String(s.merchant_id) === String(merchantId));
    
    if (merchantShop) {
        try {
            // ✅ KRSC: Merchant 토큰 만료 검증 및 갱신
            accessToken = await ensureValidMerchantToken(merchantShop, merchantId);
            console.log('✅ [getPublishableShop] Merchant token validated/refreshed');
        } catch (error) {
            // 토큰 검증 실패 시 기존 로직 유지 (fallback)
            if (merchantShop?.merchant_access_token) {
                accessToken = merchantShop.merchant_access_token;
                console.log('⚠️ [getPublishableShop] Token validation failed, using stored token:', error.message);
            } else {
                throw new Error(`Merchant token validation failed: ${error.message}`);
            }
        }
    }
    // ===== 최신 merchant 토큰 가져오기 및 검증 끝 =====
    
    try {

        const finalPartnerId = partnerId || 2013644;
        const finalPartnerKey = partnerKey || '';
        console.log('🌐 [getPublishableShop] 시작:', { merchantId, globalItemId });

        const host = environment === 'test'
            ? 'https://partner.test-stable.shopeemobile.com'
            : 'https://partner.shopeemobile.com';

        const path = '/api/v2/global_product/get_publishable_shop';
        const timestamp = Math.floor(Date.now() / 1000);

        const baseString = `${finalPartnerId}${path}${timestamp}${accessToken}${merchantId}`;
        const sign = await generateHMAC(baseString, finalPartnerKey);

        const url = `${host}${path}?` +
            `partner_id=${finalPartnerId}` +
            `&timestamp=${timestamp}` +
            `&access_token=${accessToken}` +
            `&merchant_id=${merchantId}` +
            `&sign=${sign}` +
            `&global_item_id=${globalItemId}`;

        console.log('🌐 [getPublishableShop] API 호출...');

        const response = await fetch(url, { method: 'GET' });
        const data = await response.json();

        console.log('🌐 [getPublishableShop] API 응답:', JSON.stringify(data, null, 2));

        if (data.error) {
            console.error('❌ [getPublishableShop] API 오류:', data.error, data.message);
            return { success: false, error: data.message || data.error };
        }

        // 응답 구조: { response: { publishable_shop: [{ shop_id, shop_region }], unpublishable_shop: [...] } }
        return {
            success: true,
            publishableShops: data.response?.publishable_shop || [],
            unpublishableShops: data.response?.unpublishable_shop || [],
            raw: data
        };

    } catch (error) {
        console.error('❌ [getPublishableShop] Error:', error);
        return { success: false, error: error.message };
    }
}

// createPublishTask

async function createPublishTask({ merchantId, partnerId, partnerKey, accessToken, environment, globalItemId, shopRegionPrices, shopId, shopRegion }) {
    // ===== 최신 merchant 토큰 가져오기 및 검증 =====
    const storageData = await chrome.storage.local.get(['connectedShops']);
    const connectedShops = storageData.connectedShops || [];
    const merchantShop = connectedShops.find(s => String(s.merchant_id) === String(merchantId));
    
    if (merchantShop) {
        try {
            // ✅ KRSC: Merchant 토큰 만료 검증 및 갱신
            accessToken = await ensureValidMerchantToken(merchantShop, merchantId);
            console.log('✅ [createPublishTask] Merchant token validated/refreshed');
        } catch (error) {
            // 토큰 검증 실패 시 기존 로직 유지 (fallback)
            if (merchantShop?.merchant_access_token) {
                accessToken = merchantShop.merchant_access_token;
                console.log('⚠️ [createPublishTask] Token validation failed, using stored token:', error.message);
            } else {
                throw new Error(`Merchant token validation failed: ${error.message}`);
            }
        }
    }
    // ===== 최신 merchant 토큰 가져오기 및 검증 끝 =====
    
    try {
        console.log('🌐 [createPublishTask] 시작:', { merchantId, globalItemId, shopRegionPrices, shopId, shopRegion });

        const host = environment === 'test'
            ? 'https://partner.test-stable.shopeemobile.com'
            : 'https://partner.shopeemobile.com';

        const path = '/api/v2/global_product/create_publish_task';
        const timestamp = Math.floor(Date.now() / 1000);

        const baseString = `${partnerId}${path}${timestamp}${accessToken}${merchantId}`;
        const sign = await generateHMAC(baseString, partnerKey);

        const url = `${host}${path}?` +
            `partner_id=${partnerId}` +
            `&timestamp=${timestamp}` +
            `&access_token=${accessToken}` +
            `&merchant_id=${merchantId}` +
            `&sign=${sign}`;

        // Request Body 구성
        // API 문서에 따르면 shop_region_list가 아니라 개별 필드로 전달
        // shopId와 shopRegion이 있으면 우선 사용, 없으면 shopRegionPrices의 첫 번째 항목 사용
        let finalShopId, finalShopRegion;
        
        if (shopId && shopRegion) {
            finalShopId = parseInt(shopId);
            finalShopRegion = (shopRegion || '').toUpperCase();
            if (!finalShopRegion) {
                return { success: false, error: 'shopRegion이 필요합니다.' };
            }
        } else if (shopRegionPrices && shopRegionPrices.length > 0) {
            const firstShop = shopRegionPrices[0];
            finalShopId = parseInt(firstShop.shop_id);
            finalShopRegion = (firstShop.shop_region || firstShop.region || '').toUpperCase();
            if (!finalShopRegion) {
                return { success: false, error: 'shopRegion이 필요합니다.' };
            }
        } else {
            return { success: false, error: 'shopId/shopRegion 또는 shopRegionPrices가 필요합니다.' };
        }

        const requestBody = {
            global_item_id: globalItemId,
            shop_id: finalShopId,
            shop_region: finalShopRegion
        };

        // 가격 정보가 있으면 추가 (shopRegionPrices에서 가져오기)
        if (shopRegionPrices && shopRegionPrices.length > 0) {
            const shopInfo = shopRegionPrices.find(srp => String(srp.shop_id) === String(finalShopId)) || shopRegionPrices[0];
                
            if (shopInfo.item_price !== undefined) {
                requestBody.item = requestBody.item || {};
                requestBody.item.original_price = shopInfo.item_price;
                }
                
            if (shopInfo.model_price && shopInfo.model_price.length > 0) {
                requestBody.item = requestBody.item || {};
                requestBody.item.model = shopInfo.model_price;
                }
        }

        console.log('🌐 [createPublishTask] Request Body:', JSON.stringify(requestBody, null, 2));

        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody)
        });

        const data = await response.json();

        console.log('🌐 [createPublishTask] API 응답:', JSON.stringify(data, null, 2));

        if (data.error) {
            console.error('❌ [createPublishTask] API 오류:', data.error, data.message);
            return { success: false, error: data.message || data.error };
        }

        // 응답 구조: { response: { publish_task_id } }
        return {
            success: true,
            publishTaskId: data.response?.publish_task_id,
            raw: data
        };

    } catch (error) {
        console.error('❌ [createPublishTask] Error:', error);
        return { success: false, error: error.message };
    }
}


// getPublishTaskResult

async function getPublishTaskResult({ merchantId, partnerId, partnerKey, accessToken, environment, publishTaskId }) {
    // ===== 최신 merchant 토큰 가져오기 및 검증 =====
    const storageData = await chrome.storage.local.get(['connectedShops']);
    const connectedShops = storageData.connectedShops || [];
    const merchantShop = connectedShops.find(s => String(s.merchant_id) === String(merchantId));
    
    if (merchantShop) {
        try {
            // ✅ KRSC: Merchant 토큰 만료 검증 및 갱신
            accessToken = await ensureValidMerchantToken(merchantShop, merchantId);
            console.log('✅ [getPublishTaskResult] Merchant token validated/refreshed');
        } catch (error) {
            // 토큰 검증 실패 시 기존 로직 유지 (fallback)
            if (merchantShop?.merchant_access_token) {
                accessToken = merchantShop.merchant_access_token;
                console.log('⚠️ [getPublishTaskResult] Token validation failed, using stored token:', error.message);
            } else {
                throw new Error(`Merchant token validation failed: ${error.message}`);
            }
        }
    }
    // ===== 최신 merchant 토큰 가져오기 및 검증 끝 =====
    
    try {
        console.log('🌐 [getPublishTaskResult] 시작:', { merchantId, publishTaskId });

        const host = environment === 'test'
            ? 'https://partner.test-stable.shopeemobile.com'
            : 'https://partner.shopeemobile.com';

        const path = '/api/v2/global_product/get_publish_task_result';
        const timestamp = Math.floor(Date.now() / 1000);

        const baseString = `${partnerId}${path}${timestamp}${accessToken}${merchantId}`;
        const sign = await generateHMAC(baseString, partnerKey);

        const url = `${host}${path}?` +
            `partner_id=${partnerId}` +
            `&timestamp=${timestamp}` +
            `&access_token=${accessToken}` +
            `&merchant_id=${merchantId}` +
            `&sign=${sign}` +
            `&publish_task_id=${publishTaskId}`;

        console.log('🌐 [getPublishTaskResult] API 호출...');

        const response = await fetch(url, { method: 'GET' });
        const data = await response.json();

        console.log('🌐 [getPublishTaskResult] API 응답:', JSON.stringify(data, null, 2));

        if (data.error) {
            console.error('❌ [getPublishTaskResult] API 오류:', data.error, data.message);
            return { success: false, error: data.message || data.error };
        }

        // 응답 구조: { response: { publish_result: { status, success_item: [], failed_item: [] } } }
        const publishResult = data.response?.publish_result || {};
        
        return {
            success: true,
            status: publishResult.status, // PROCESSING, DONE
            successItems: publishResult.success_item || [],
            failedItems: publishResult.failed_item || [],
            raw: data
        };

    } catch (error) {
        console.error('❌ [getPublishTaskResult] Error:', error);
        return { success: false, error: error.message };
    }
}


// waitForPublishTaskCompletion

async function waitForPublishTaskCompletion({ merchantId, partnerId, partnerKey, accessToken, environment, publishTaskId, maxWaitMs = 60000, pollIntervalMs = 2000 }) {
    const startTime = Date.now();
    
    while (Date.now() - startTime < maxWaitMs) {
        const result = await getPublishTaskResult({
            merchantId, partnerId, partnerKey, accessToken, environment, publishTaskId
        });
        
        if (!result.success) {
            return result;
        }
        
        if (result.status === 'DONE') {
            console.log('✅ [waitForPublishTaskCompletion] 퍼블리시 완료!', {
                successCount: result.successItems.length,
                failedCount: result.failedItems.length
            });
            return result;
        }
        
        console.log(`⏳ [waitForPublishTaskCompletion] 처리 중... (${Math.floor((Date.now() - startTime) / 1000)}초 경과)`);
        
        // 대기
        await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
    }
    
    return { success: false, error: '퍼블리시 태스크 타임아웃 (60초 초과)' };
}

// 글로벌 아이템 퍼블리시 전체 플로우
async function publishGlobalItem({ merchantId, partnerId, partnerKey, accessToken, environment, globalItemId, targetShops, priceMapping, shopId, shopRegion, sourceGlobalItemId, sourceMerchantId }) {

// translateToJapanese

async function translateToJapanese(text, apiKey) {
    if (!text || !apiKey) {
        return text;
    }

    // API Key 형식으로 URL 결정
    // 무료 플랜 Key는 ':fx'로 끝남
    const isFreeKey = apiKey.endsWith(':fx');
    const apiUrl = isFreeKey 
        ? 'https://api-free.deepl.com/v2/translate'
        : 'https://api.deepl.com/v2/translate';

    console.log('🌐 [DeepL] 번역 요청:', { 
        textLength: text.length, 
        isFreeKey,
        apiUrl 
    });

    try {
        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: {
                'Authorization': `DeepL-Auth-Key ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                text: [text.substring(0, 5000)], // 5000자 제한
                target_lang: 'JA'
            })
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error('❌ [DeepL] API 오류:', response.status, errorText);
            // 번역 실패해도 원본 반환하고 계속 진행
            return text;
        }

        const result = await response.json();
        const translated = result.translations?.[0]?.text || text;
        console.log('✅ [DeepL] 번역 완료:', translated.substring(0, 50) + '...');
        return translated;

    } catch (error) {
        console.error('❌ [DeepL] 번역 오류:', error.message);
        // 에러 발생해도 원본 반환하고 계속 진행
        return text;
    }
}

// currentProductContext + setProductContext

let currentProductContext = { title: '', mainSku: '', mainPrice: 0 };

function setProductContext(title, mainSku, mainPrice) {
    currentProductContext = { title, mainSku, mainPrice };
}


// getJpyPrice (needs loadSheetPriceData, showPriceConfirmDialog stubs)

async function loadSheetPriceData() { return new Map(); }

async function showPriceConfirmDialog(title, sku, sgd, calculatedPrice, optionName) { return calculatedPrice; }

async function getJpyPrice(sku, sgdPrice, optionName = null, skipDialog = false) {
    const priceMap = await loadSheetPriceData();
    
    if (!sku) {
        console.log('⚠️ SKU가 없어서 계산 가격 사용');
        const calculatedPrice = calculateJpyPrice(sgdPrice);
        
        if (!skipDialog) {
            const finalPrice = await showPriceConfirmDialog(
                currentProductContext.title,
                '(SKU 없음)',
                sgdPrice,
                calculatedPrice,
                optionName
            );
            return { price: finalPrice, source: 'manual' };
        }
        
        return { price: calculatedPrice, source: 'calculated' };
    }
    
    // SKU 정규화: 앞뒤 공백 제거
    const normalizedSku = sku.toString().trim();
    
    // 시트에서 가격 검색
    let foundPrice = null;
    
    for (const [sheetSku, price] of priceMap.entries()) {
        const normalizedSheetSku = sheetSku.toString().trim();
        // 대소문자 구분 없이 비교
        if (normalizedSheetSku.toLowerCase() === normalizedSku.toLowerCase()) {
            foundPrice = price;
            break;
        }
    }
    
    if (foundPrice !== null) {
        console.log(`✅ 시트 가격 발견 - SKU: ${sku}, 가격: ¥${foundPrice}`);
        return { price: foundPrice, source: 'sheet' };
    }
    
    // 매칭 실패
    console.log(`❌ 시트 매칭 실패 - Shopee SKU: "${sku}"`);
    const calculatedPrice = calculateJpyPrice(sgdPrice);
    console.log(`📊 계산된 가격: ¥${calculatedPrice} (SGD ${sgdPrice}에서 변환)`);
    
    if (!skipDialog) {
        const finalPrice = await showPriceConfirmDialog(
            currentProductContext.title,
            sku,
            sgdPrice,
            calculatedPrice,
            optionName
        );
        return { price: finalPrice, source: 'manual' };
    }
    
    return { price: calculatedPrice, source: 'calculated' };
}

// calculateJpyPrice

 */
function calculateJpyPrice(sgdPrice) {
    const baseJpy = sgdPrice * 90;
    
    // 최소 가격 보장 (저가 상품 마진 확보)
    if (baseJpy < 500) {
        return Math.ceil(baseJpy / 10) * 10 + 200;  // 최소 +200엔
    } else if (baseJpy < 1000) {
        return Math.ceil(baseJpy / 10) * 10 + 100;  // +100엔
    } else {
        return Math.ceil(baseJpy / 10) * 10;  // 10엔 단위 반올림
    }
}