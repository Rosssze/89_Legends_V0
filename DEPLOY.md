# How to Deploy "89 Legends" Free on Render & Play Online With Friends

Your **89 Legends** project is a **single-server Node.js multiplayer app** (React frontend + Express/Socket.IO real-time server on one port).

---

## Step 1: Unzip First, Then Upload Files to GitHub
1. **Unzip** `89-legends-multiplayer.zip` on your computer first (do **not** upload the `.zip` file itself to GitHub!).
2. Open the extracted folder — make sure you see `package.json`, `index.html`, `src/`, `public/`, and `server/` directly inside it.
3. On [github.com](https://github.com), create a repository (or open your existing `89-legends` repo), click **Add file → Upload files**, and drag **all files and folders from inside the unzipped folder** so that `package.json` sits at the **root** of the GitHub repository (not inside a subfolder).
4. Click **Commit changes**.

---

## Step 2: Deploy Free on Render
1. Sign in to [render.com](https://render.com) with GitHub.
2. Click **New + → Web Service** (or **New + → Blueprint** to auto-read `render.yaml`).
3. Select your GitHub repository and verify these exact settings:
   - **Root Directory:** *(leave blank if `package.json` is at the repo root)*
   - **Runtime:** `Node`
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
   - **Instance Type:** `Free`
4. Click **Create Web Service** (or **Manual Deploy → Clear build cache & deploy** if updating an existing Render service).
5. After ~1–2 minutes, Render shows **Live** and gives your public URL (e.g. `https://89-legends.onrender.com`).

---

## Step 3: Invite Friends & Play
1. Open your Render URL on phone or desktop.
2. Choose **Play Online (Friends)**, type your name, and click **Create Private Room**.
3. Tap **Copy Invite Link** and share via WhatsApp/text — up to 10 players can join the same live table.

*(Note: On Render's free tier, the server sleeps after 15 minutes of inactivity and wakes automatically in ~20–30 seconds on the first visit.)*
