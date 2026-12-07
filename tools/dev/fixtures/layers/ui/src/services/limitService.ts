import http from './http';

export const fetchLimits = (customerId: string) => http.get(`/api/limits/${customerId}`);
export const updateLimit = (customerId: string, amount: number) => http.post('/api/limits/update', { customerId, amount });
export const exportLimits = () => http.get('/api/reports/export');
