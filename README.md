# Techconz Nexora — Tasks Management System

Full-stack Tasks Management System with React + Vite + Tailwind CSS frontend, Node.js + Express backend, and PostgreSQL schema.

## Repository Structure

- Root (`/`): `index.html`, `package.json`, `vite.config.js`, `tailwind.config.js`, `postcss.config.js`, `.env.example`, `.gitignore`, `README.md`
- `src/`: `main.jsx`, `App.jsx`, `index.css`
- `backend/`: `server.js`
- `database/`: `schema.sql`

## Hosting Setup (Render / Railway / VPS)

- **Build Command:** `npm install --include=dev && npm run build`
- **Start Command:** `npm start`
- **Health Check:** `/api/health`
- **Render Blueprint:** `render.yaml` is included with service name `nexora-taskmanagement` (default URL: `https://nexora-taskmanagement.onrender.com`). Custom domains such as `nexora.taskmanagement.com` can be attached in Render under **Settings → Custom Domains** if you own the root domain.
