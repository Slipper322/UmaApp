/**
 * Единый API клиент для New UI.
 * Обращается к существующим FastAPI эндпоинтам.
 */
class BackendAPI {
    constructor() {
        this.baseUrl = window.location.origin;
    }

    async request(endpoint, method = 'GET', data = null) {
        try {
            const options = { method };
            if (data instanceof FormData) {
                options.body = data;
            } else {
                options.headers = { 'Content-Type': 'application/json' };
                if (data) options.body = JSON.stringify(data);
            }

            const response = await fetch(`${this.baseUrl}${endpoint}`, options);
            const resData = await response.json();

            if (!response.ok) {
                let errMsg = `Ошибка сервера: HTTP ${response.status}`;
                if (resData.detail) {
                    errMsg = typeof resData.detail === 'object' ? JSON.stringify(resData.detail) : resData.detail;
                }
                throw new Error(errMsg);
            }
            return resData;
        } catch (error) {
            console.error(`[API v2 Error] ${method} ${endpoint}:`, error);
            throw error;
        }
    }

    async uploadScreenshot(file) {
        const formData = new FormData();
        formData.append('file', file);
        try {
            const response = await fetch(`${this.baseUrl}/api/parse`, {
                method: 'POST',
                body: formData
            });
            if (!response.ok) {
                throw new Error(`Ошибка распознавания: HTTP ${response.status}`);
            }
            return await response.json();
        } catch (error) {
            console.error("[API v2 Error] Upload screenshot:", error);
            throw error;
        }
    }
}

export const api = new BackendAPI();
