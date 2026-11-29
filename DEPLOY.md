# MeeshooShopping deployment

This project is prepared for three Render services from the same GitHub repository:

## 1. Backend
- Service type: Web Service
- Build command: `npm install`
- Start command: `npm start`
- Required environment variables: `DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, and either `ADMIN_PASSWORD` or `ADMIN_PASSWORD_HASH`.
- Set `FRONTEND_URL` to the customer and admin frontend URLs, comma separated.
- Optional UPI variables: `UPI_ID`, `UPI_NAME`, `UPI_QR_URL`.

## 2. Customer website
- Service type: Static Site
- Build command: `npm install && npm run build`
- Publish directory: `dist`
- Environment variables:
  - `VITE_SITE_MODE=customer`
  - `VITE_API_URL=https://YOUR-BACKEND.onrender.com`
- Attach your customer custom domain, for example `MeeshooShopping.com`.
- Add Render Rewrite: `/*` → `/index.html` so direct product URLs like `/product/iphone-15` work after refresh and from Instagram.

## 3. Admin website
- Service type: Static Site
- Build command: `npm install && npm run build`
- Publish directory: `dist`
- Environment variables:
  - `VITE_SITE_MODE=admin`
  - `VITE_API_URL=https://YOUR-BACKEND.onrender.com`
- Attach a separate admin domain/subdomain, for example `admin.MeeshooShopping.com`.

The customer build contains no Admin navigation. The admin build opens only the Admin Panel.

## Product / homepage features
- Unlimited-style multiple product image fields (no old 8-image application limit; request size is the practical limit).
- Best Selling, New Arrival and Featured flags are controlled from Admin.
- Homepage offer popup and Best Selling title are controlled from Admin.
- Admin login attempts are rate-limited and recorded with time, IP, email, status and user agent.

## Images / banners
- Product photos are uploaded directly from the Admin product form; no image URL is required.
- Homepage campaign slides can each use a separate uploaded image, and default local SVG campaign artwork is bundled for fashion, electronics, beauty/lifestyle and footwear.
- Images are selected directly from the device and compressed in the browser before being saved in the existing product/homepage records. No external image URL is required. For very large catalogs, move image storage to object storage/CDN before scaling production.


## Important production checks
- Do not commit `.env` or real secrets to GitHub.
- Keep a PostgreSQL backup before the first deployment after schema changes.
- On the customer Render Static Site add Rewrite `/*` -> `/index.html` so `/product/<slug>` works on refresh and from Instagram.
- Product/banner images are selected directly from the device, compressed in the browser and stored in the existing application records. For a large catalog, migrate image storage to object storage/CDN before scaling.
- Test one complete path after deployment: category -> product -> direct refresh -> add to cart -> address -> UPI/UTR -> order -> admin verification.

## Customer authentication and homepage controls (updated source)
- Customer registration and login now use a customer-created password. Passwords are bcrypt-hashed; the customer receives a signed 30-day JWT. The email-only login endpoint remains present but returns HTTP 410 so it cannot bypass password authentication.
- The backend startup migration adds `store_users.password_hash` safely with `ADD COLUMN IF NOT EXISTS`. The equivalent standalone migration is in `migrations/2026-11-29-customer-password-auth.sql`.
- Checkout order creation and UPI transaction submission require the customer JWT and use the email from the verified token.
- Homepage banner slides, promotional offers and logo are stored in the existing `store_settings` JSON record through the Admin-only homepage settings API. No new database/table is needed for those settings.
- The customer homepage renders separate Trending, Best Selling, Featured Collections, New Arrivals, Top Discounts and Popular Categories sections only when real product data is available. No default fake rating or fabricated customer review is inserted.
- The customer homepage uses a four-slide responsive carousel by default, with local SVG artwork included in `public/banners/`. Admin can upload/replace images, edit slide copy and destinations, activate/deactivate and reorder slides, and add slides (up to 20). At least four slide records are retained in the Admin editor.
- Admin can upload a logo or restore the text logo from the dedicated Website Settings & Logo panel. The chosen logo is shown in the customer header and footer.
- Admin can create, edit, delete, activate/deactivate, reorder and upload images for promotional offers. Active offers are shown on the customer homepage.
- Grocery is excluded from public product queries, public product detail/suggestions, homepage product collections and customer-facing category lists. Existing Grocery rows are not deleted.
- City and State checkout fields provide native datalist suggestions and still accept typed values not in the suggestion list.

## Deployment note
The backend still requires a PostgreSQL `DATABASE_URL` to start. This source update does not create or connect a database. Set up PostgreSQL and the existing Render environment variables when you are ready to deploy. Do not commit `.env` or database credentials.
