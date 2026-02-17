async function getSelectedQoo10Shops() {
    const checkboxes = document.querySelectorAll('.qoo10-shop-checkbox:checked');
    const result = await chrome.storage.local.get(['qoo10Shops']);
    const allShops = result.qoo10Shops || [];
    
    const selectedShops = [];
    checkboxes.forEach(cb => {
        const index = parseInt(cb.dataset.shopIndex);
        if (allShops[index]) {
            selectedShops.push(allShops[index]);
        }
    });
    
    return selectedShops;