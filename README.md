# Mpee Kitchenette ERP

## Run on the host computer

Prerequisite: Node.js LTS.

1. Install dependencies with `npm install`.
2. Build the web app with `npm run build`.
3. Start the server with `npm start`.
4. Open `http://localhost:3000` on the host computer and create the first administrator. The initial setup is only allowed from the host computer; use a unique password of at least 12 characters.
5. In the ERP, use **User & Login Access** to create employee accounts. Share each new password with its user when it is shown once.

The server stores shared ERP records and hashed passwords on the host computer in `.erp-data\erp-state.json`. Browser devices do not keep separate ERP datasets. Keep the host computer powered on and connected for other users to access the ERP.

## Public access

Run `start-erp-public.cmd` on Windows. It builds and starts the ERP server, then opens a Cloudflare quick tunnel. Share the HTTPS URL printed in the **MPEE ERP Public Tunnel** window. Quick-tunnel URLs are temporary and can change when restarted. Public access works only while both the host computer and tunnel are running.

Back up `.erp-data\erp-state.json` regularly and keep it private. There are no built-in employee login credentials; the first administrator creates all accounts.

## Development

Run `npm run dev` for Vite development. The API is served by `npm start` on port 3000; to use the development frontend, run the API on port 3001 by setting `PORT=3001` before starting it.
