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

**의존성 (동일 파일 또는 별도 모듈로 필요):**  
`generateSignature`, `generateHMAC`, `getClientSecret`, `getShopInfo`, `getMerchantInfo`, `ensureValidToken`, `ensureValidMerchantToken`, `addGlobalItem`, `initTierVariation`, `getGlobalItemInfo`, `getGlobalModelList`, `getPublishableShop`, `createPublishTask`, `waitForPublishTaskCompletion`, `translateToJapanese`, `convertShopeeOptionsToQoo10`, `uploadImageToQoo10`, `getQoo10ShippingNo`, `mapShopeeToQoo10Category`, `setProductContext`, `getJpyPrice`, `calculateJpyPrice`, `DEFAULT_PARTNER_ID`, `DEFAULT_PARTNER_KEY`, `refreshPromises` (Map).  
또한 `KEYWORD_TO_QOO10_CATEGORY`, `DEFAULT_QOO10_CATEGORY`, `mapShopeeToQoo10Category` 등 큐텐 카테고리 매핑 데이터.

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
