export default { get: (url: string) => fetch(url), post: (url: string, body: unknown) => fetch(url, { method: 'POST', body: JSON.stringify(body) }) };
