# GroceriesCheck

A static, browser-only grocery checklist. Paste an order confirmation to extract products, then add delivery photos and ask a vision-capable AI model to mark only unmistakable matches.

## Run locally

Open `index.html` in a browser, or serve the folder with any static web server.

## Deploy with GitHub Pages

1. Open the repository's **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Select `main` (or `feature/groceries-check-app` to preview this version) and `/ (root)`, then save.
4. Wait for GitHub Pages to publish the site.

## AI configuration

On first use, enter:
- API base URL (default: `https://vibecoding-ai-api.copileo.workers.dev/v1`)
- Model (default: `gpt-5.4-nano`)
- Your own API key

The model must support image input for delivery-photo matching. The API provider must permit browser-origin requests (CORS). The user pays their provider for API usage.

## Privacy and security

- There is no app backend or database.
- The API key is held in JavaScript memory only; it is not written to localStorage, cookies, or this repository. Refreshing or closing the tab clears it.
- Order text and selected images are sent directly from the browser to the configured AI provider.
- While the page is open, the key is available to the page's JavaScript. Use this only on a device and website you trust; do not use a shared or public computer.
- GitHub Pages is public hosting for a public repository. Never put API keys or private order data in the source code.

## Notes

Photo matching is intentionally conservative, but AI can still make mistakes. Review every automatically checked item and manually correct the list as needed.