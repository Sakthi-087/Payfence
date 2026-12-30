import {z} from 'zod';

const tokenHash=z.string().min(1).max(1024).regex(/^[A-Za-z0-9_-]+$/);
const linkType=z.enum(['email','signup','recovery']);
export const emailLink=z.object({token_hash:tokenHash,type:linkType});
export const emailConfirmation=emailLink.extend({email:z.string().trim().pipe(z.email().max(254))});
export type EmailLink=z.infer<typeof emailLink>;

// strict-origin preserves the Origin header on a same-origin form POST,
// without forwarding the token-bearing URL in Referer.
export const confirmationHeaders={
 'Content-Type':'text/html; charset=utf-8',
 'Cache-Control':'no-store',
 'Referrer-Policy':'strict-origin',
 'Content-Security-Policy':"default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
 'X-Frame-Options':'DENY',
 'X-Robots-Tag':'noindex, nofollow',
 'X-Content-Type-Options':'nosniff'
};
export function confirmationPage(link:EmailLink){
 // Validate before interpolating; both values have a restricted alphabet.
 const {token_hash,type}=emailLink.parse(link);
 const recovery=type==='recovery';
 const heading=recovery?'Confirm password recovery':'Confirm your email';
 return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>${heading} | PayFence</title><link rel="stylesheet" href="/legal.css"></head>
<body><header class="legal-header"><div><a class="brand" href="/"><img src="/icon-192.png" alt="">PayFence</a></div></header>
<main class="legal-main confirm-main"><h1>${heading}</h1><p>Enter the email address you used for your PayFence account to continue. Only proceed if you requested this link.</p>
<form class="confirm-form" method="post" action="/api/auth/confirm">
<input type="hidden" name="token_hash" value="${token_hash}"><input type="hidden" name="type" value="${type}">
<label for="confirm-email">Your email address</label><input id="confirm-email" name="email" type="email" autocomplete="email" maxlength="254" required>
<p class="legal-meta">Use the exact address you registered. If the link is invalid or the address does not match, request a fresh link.</p>
<button type="submit">${recovery?'Continue to reset password':'Confirm and sign in'}</button>
</form><div class="legal-footer"><a href="/">Back to sign in</a></div>
</main></body></html>`;
}
