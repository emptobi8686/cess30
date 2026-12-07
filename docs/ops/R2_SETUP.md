# Tutorial files: setting up Cloudflare R2 (step by step)

## Do I need this?

| Without R2 (works today) | With R2 |
| --- | --- |
| Tutors can upload **PDFs and image sets**. They are stored in Supabase. | Tutors can upload **PDFs, image sets and MP4 videos**. All are stored in R2. |
| "Upload a video" is greyed out. Video *links* (YouTube etc.) still work. | "Upload a video" is enabled. |
| Every time a student opens a PDF or an image it uses Supabase's monthly bandwidth (about 5 GB a month on the free plan, shared with the whole site). | Students opening files use **no** Supabase bandwidth. R2 downloads are free. |

So R2 is optional for PDFs and images, and required for uploaded videos.

**Cost:** R2's free tier is 10 GB of storage with free downloads. Cloudflare asks for a payment
card to switch R2 on, but you are not charged while you stay inside the free tier.

**Order matters:** the R2 code ships with the Tutorials pull request. Do steps 1–4 whenever you
like, but step 5 (redeploy) only does something after that pull request is merged.

You will collect **four values**. Keep them in a notepad as you go:

| # | Value | Where it comes from | Secret? |
| --- | --- | --- | --- |
| A | Account ID | Step 1 | No |
| B | Bucket name | Step 2 | No |
| C | Access Key ID | Step 4 | Yes, treat as private |
| D | Secret Access Key | Step 4 | **Yes, never share it, never paste it in chat** |

---

## Step 1: Switch on R2 and copy your Account ID (value A)

1. Go to <https://dash.cloudflare.com> and sign in (create a free account if you have none).
2. In the left menu, click **R2 Object Storage**.
3. If this is the first time, Cloudflare asks you to add a payment method and agree to the R2
   terms. Do that.
4. On the R2 overview page, look on the right for **Account Details** → **Account ID**. It is
   32 characters of letters `a–f` and digits. Click copy. **This is value A.**

## Step 2: Create the bucket (value B)

1. On the R2 overview page, click **Create bucket**.
2. Bucket name: `blueprint-tutorials` (lowercase letters, digits and hyphens only).
   **This is value B.**
3. Location: leave **Automatic**. Storage class: leave **Standard**.
4. Click **Create bucket**.
5. Do **not** turn on "Public access" / "r2.dev subdomain". The bucket must stay private; the
   site hands out short-lived links itself.

## Step 3: Allow the website to talk to the bucket (CORS)

Tutors' browsers upload straight to R2 and students' browsers read straight from it, so the
bucket must accept requests from the website's address.

1. Open the bucket → **Settings** tab → scroll to **CORS Policy** → **Add CORS policy**
   (or **Edit**).
2. Delete whatever is in the box and paste exactly this:

   ```json
   [
     {
       "AllowedOrigins": ["https://cess30.vercel.app"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["content-type", "range"],
       "ExposeHeaders": ["content-length", "content-range", "accept-ranges"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

3. Click **Save**.

If the site is also served from another address (a custom domain, or `http://localhost:3000`
for local testing), add it inside the `AllowedOrigins` list, e.g.
`["https://cess30.vercel.app", "http://localhost:3000"]`.

## Step 4: Create a key the website uses (values C and D)

1. Go back to the **R2 Object Storage** overview page.
2. Click **Manage API tokens** (on the right, under Account Details) → **Create API token**
   (if asked, choose an *Account* token).
3. Fill in:
   - Token name: `blueprint-website`
   - Permissions: **Object Read & Write**
   - Specify bucket(s): **Apply to specific buckets only** → choose the bucket from step 2
   - TTL: **Forever** (or a date, if you are happy to repeat this step then)
4. Click **Create API token**.
5. The next page shows several values. You need only two:
   - **Access Key ID**: this is value C.
   - **Secret Access Key**: this is value D. It is shown **only once**. Copy it now. If you
     lose it, delete the token and create a new one.

   Ignore the "Token value" and the endpoint URL; the site does not use them.

## Step 5: Put the four values into Vercel and redeploy

1. Go to <https://vercel.com> → project **cess30** → **Settings** → **Environment Variables**.
2. Add these four, one at a time. For each, tick **Production** (also tick **Preview** if you want
   preview deployments to upload too), then click **Save**:

   | Key (type exactly) | Value |
   | --- | --- |
   | `R2_ACCOUNT_ID` | value A |
   | `R2_BUCKET` | value B |
   | `R2_ACCESS_KEY_ID` | value C |
   | `R2_SECRET_ACCESS_KEY` | value D (turn on **Sensitive**) |

   Do **not** add `NEXT_PUBLIC_` to any of these names; that would expose them to browsers.
3. Redeploy so the new values take effect: **Deployments** tab → the newest *Production*
   deployment → **⋯** menu → **Redeploy**. (Adding variables does not affect the deployment that is
   already running.)

## Step 6: Check it works

1. Sign in as a tutor → **Tutorials** (in the staff workspace) → **Add material**. "Upload a
   video" is now clickable.
2. Upload a short MP4. The progress bar fills, then the page says the file was uploaded and checked.
3. Publish it. Sign in as a student at that level and open it: it plays in the page. Leave
   halfway, reopen, and it resumes.
4. Upload and publish a PDF the same way: it opens in the in-app reader, pages turn, Download works.

### If something goes wrong

| What you see | Most likely cause | Fix |
| --- | --- | --- |
| "Upload a video" still greyed out | No redeploy since adding the variables, or a name is misspelled | Check the four keys in Vercel, then redeploy |
| "The upload was interrupted" | CORS (step 3) missing or the site address is wrong | Re-check the `AllowedOrigins` address, including `https://` and no trailing `/` |
| Upload fails with an access or permission error | Key (step 4) limited to a different bucket, or C/D swapped | Create a new token for the right bucket and update C and D in Vercel, then redeploy |
| Video uploads but will not play | File is not H.264/AAC MP4 | Re-export as MP4 (H.264 video, AAC audio), 720p |

---

## Background (for reference)

- R2 stores each file exactly as uploaded. It does **not** make extra qualities. Ask tutors to
  export 720p MP4 (H.264 + AAC) so it plays well on mobile data.
- The site gives out **signed links**: an upload link valid 15 minutes, a viewing link valid 1
  hour (PDFs) or 4 hours (videos). Anyone holding a link can use it until it expires; links are
  not single-use. The bucket itself stays private.
- Image sets (up to 20 JPG, PNG or WebP images, 10 MB each) use the same bucket, the same CORS
  rule and the same signed links as PDFs. Nothing extra to set up.
- PDFs uploaded before R2 was set up stay in Supabase and keep working. To move one to R2:
  withdraw it, move it back to drafts, upload the file again, publish.
- Optional tidy-up: bucket → Settings → **Object lifecycle rules** → add a rule to abort
  incomplete multipart uploads after 1 day.
- The site's security policy (which addresses browsers may contact) is built during deployment
  from `R2_ACCOUNT_ID`. That is why step 5 needs a redeploy.
