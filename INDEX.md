# shopee-copy-lite 추출 함수 목록

원본: `쇼피 api(16 토큰 수정중16)`  
용도: 새 프로젝트 `shopee-copy-lite`에서 복사·큐텐·토큰 관련 로직만 사용할 때 참고.

---

## background.js 추출 함수 (원본 줄 번호)

| 파일명 | 함수명 | 원본 줄 |
|--------|--------|--------|
| bg_handleCopyProducts.js | handleCopyProducts | 2167-2936 |
| bg_handleRefreshToken.js | handleRefreshToken | 3012-3391 |
| bg_handleTokenExchange.js | handleTokenExchange | 1338-1341 |
| bg_handleTokenExchangeDirect.js | handleTokenExchangeDirect | 1030-1336 |
| bg_publishGlobalItem.js | publishGlobalItem | 9289-9534 |
| bg_handleRegisterQoo10Product.js | handleRegisterQoo10Product | 13031-13091 |
| bg_convertShopeeToQoo10.js | convertShopeeToQoo10 | 11817-11999 |
| bg_registerQoo10Product.js | registerQoo10Product | 12248-13027 |
| bg_handleSearchQoo10ProductBySku.js | handleSearchQoo10ProductBySku | 5786-5838 |
| bg_handleRegisterQoo10OptionImages.js | handleRegisterQoo10OptionImages | 5843-6037 |
| **bg_utils.js** | Shopee API·토큰·퍼블리시·가격 유틸 (generateSignature, ensureValidToken, addGlobalItem, getJpyPrice 등) | 3393-4377, 4476-4585, 8118-8217, 8995-9288, 11300-11347, 11482-11570 |
| **bg_qoo10_utils.js** | Qoo10 변환·이미지·배송·카테고리 (convertShopeeOptionsToQoo10, mapShopeeToQoo10Category 등) | 11579-11816, 12104-12162, 12206-12239, 13099-13263 |

**의존성 – 아래 유틸 파일로 제공:**  
- **bg_utils.js**: `generateSignature`, `generateHMAC`, `getClientSecret`, `getShopInfo`, `getMerchantInfo`, `ensureValidToken`, `ensureValidMerchantToken`, `addGlobalItem`, `initTierVariation`, `getGlobalItemInfo`, `getGlobalModelList`, `getPublishableShop`, `createPublishTask`, `getPublishTaskResult`, `waitForPublishTaskCompletion`, `translateToJapanese`, `setProductContext`, `getJpyPrice`, `calculateJpyPrice`, `currentProductContext`, `syncTokensFromCloud`(스텁), `loadSheetPriceData`(스텁), `showPriceConfirmDialog`(스텁), `DEFAULT_PARTNER_ID`, `DEFAULT_PARTNER_KEY`, `refreshPromises` (Map).  
- **bg_qoo10_utils.js**: `convertShopeeOptionsToQoo10`, `uploadImageToQoo10`, `getQoo10ShippingNo`, `KEYWORD_TO_QOO10_CATEGORY`, `DEFAULT_QOO10_CATEGORY`, `mapShopeeToQoo10Category`.

---

## dashboard.js 추출 함수 (원본 줄 번호)

| 파일명 | 함수명 | 원본 줄 |
|--------|--------|--------|
| dash_copySelectedProducts.js | copySelectedProducts | 9267-9489 |
| dash_handleQoo10Copy.js | handleQoo10Copy | 9491-9800 |
| dash_registerOptionImagesOnly.js | registerOptionImagesOnly | 4166-4324 |
| dash_normalizeSkuForQoo10.js | normalizeSkuForQoo10 | 4146-4164 |
| dash_getSelectedQoo10Shops.js | getSelectedQoo10Shops | 4129-4142 |
| dash_loadProducts.js | loadProducts | 8618-8810 |

**의존성:**  
`showAlert`, `getSelectedTargetShops`, `shops`, `products`, `selectedProducts`, `currentSourceShopId`, `displayGlobalCopyResults`, `displayCopyResults`, `copySearchType`, `filteredProducts`, `totalProducts`, `currentPage`, `updatePagination`, `updateSelectedCount`, `displayProducts`, `saveRecentProductSearch` 등.  
전역/페이지 상태 변수는 새 프로젝트에서 동일 이름으로 두거나 리팩터링 필요.

---

## 참고

- **handleExchangeToken**: 원본에는 이 이름의 함수가 없고, 메시지 `action === 'exchangeToken'`이 **handleTokenExchange**를 호출합니다. handleTokenExchange는 **handleTokenExchangeDirect**만 호출하므로, 두 파일 모두 추출해 두었습니다. (토큰 발급/갱신 = exchange → handleTokenExchangeDirect, 갱신만 = refresh → handleRefreshToken)
- 새 프로젝트에서는 `api/shopee-api.js`, `api/qoo10-api.js`로 API 호출을 분리하고, `auth.js`에서 토큰 발급/갱신만 담당하도록 구성하는 것을 권장합니다.
