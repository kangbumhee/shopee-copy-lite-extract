async function handleTokenExchange(request, sendResponse) {
    const response = await handleTokenExchangeDirect(request);
    sendResponse(response);
}