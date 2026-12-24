export default {
	fetch: (
		request: Request,
		{ ASSETS }: { readonly ASSETS: { readonly fetch: (request: Request) => Promise<Response> } },
	) => ASSETS.fetch(request),
};
