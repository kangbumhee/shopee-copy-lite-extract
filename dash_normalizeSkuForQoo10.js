function normalizeSkuForQoo10(sku) {
    if (!sku) return '';
    
    // "PKM 1064902 Yellow" -> "PKM 1064902"
    // 패턴: 문자 + 숫자까지만 추출
    const match = sku.match(/^([A-Za-z]+\s*\d+)/);
    if (match) {
        return match[1].trim();
    }
    
    // 또는 첫 두 단어만 (코드 + 숫자)
    const parts = sku.split(/\s+/);
    if (parts.length >= 2) {
        return `${parts[0]} ${parts[1]}`;
    }
    
    return sku;
}
