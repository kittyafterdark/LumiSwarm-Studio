const UPDATE_NOTICE_STYLE=`
.ss-update-notice-dialog{position:fixed;inset:var(--app-interactive-safe-top,0px) 0 0;margin:auto;padding:0;width:min(620px,calc(var(--app-scaled-viewport-width,100vw) - 28px));max-width:none;max-height:min(820px,calc(var(--app-interactive-viewport-height,100dvh) - var(--app-interactive-safe-top,0px) - 28px));border:1px solid var(--ss-outline);border-radius:var(--ss-panel-radius,20px);background:var(--ss-panel-bg);color:var(--ss-text);font:14px/1.5 var(--lumiverse-font-family,system-ui,sans-serif);box-sizing:border-box;box-shadow:0 28px 100px color-mix(in srgb,var(--ss-canvas-bg) 75%,transparent);overflow:hidden}
.ss-update-notice-dialog[open]{display:flex;flex-direction:column;animation:ss-update-notice-enter .18s ease-out}
.ss-update-notice-dialog::backdrop{background:color-mix(in srgb,var(--ss-canvas-bg) 70%,transparent);backdrop-filter:blur(6px)}
.ss-update-notice-top{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px 26px;border-bottom:1px solid var(--ss-outline);flex:none}
.ss-update-notice-brand{font-size:10px;font-weight:750;letter-spacing:.16em;color:var(--ss-muted)}
.ss-update-notice-dialog button{font:inherit;cursor:pointer;border-radius:var(--ss-control-radius,9px);transition:background .15s,color .15s}
.ss-update-notice-dialog button:focus-visible{outline:2px solid var(--ss-accent);outline-offset:3px}
.ss-update-notice-close{border:1px solid var(--ss-outline);color:var(--ss-muted);background:transparent;padding:6px 10px;font-size:12px!important}
.ss-update-notice-close:hover{color:var(--ss-text);background:var(--ss-header-bg)}
.ss-update-notice-body{padding:26px 30px 18px;overflow:auto;min-height:0;overscroll-behavior:contain}
.ss-update-notice-heading{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.ss-update-notice-heading h1{font:500 clamp(30px,5vw,42px)/1.12 var(--lumiverse-font-display,Georgia,serif);letter-spacing:-.035em;margin:0}
.ss-update-notice-version{border:1px solid color-mix(in srgb,var(--ss-accent) 45%,var(--ss-outline));border-radius:999px;padding:4px 10px;font-size:12px;font-weight:650;color:var(--ss-accent);background:color-mix(in srgb,var(--ss-accent) 8%,transparent)}
.ss-update-notice-title{font-size:19px;font-weight:550;line-height:1.3;letter-spacing:-.02em;margin:18px 0 6px}
.ss-update-notice-intro{font-size:13px;color:var(--ss-muted);margin:0 0 22px;line-height:1.6}
.ss-update-notice-section{display:grid;grid-template-columns:28px minmax(0,1fr);gap:14px;padding:16px 0;border-top:1px solid var(--ss-outline)}
.ss-update-notice-number{font-size:11px;color:var(--ss-accent);font-variant-numeric:tabular-nums;padding-top:2px}
.ss-update-notice-section h3{font-size:15px;line-height:1.35;font-weight:650;margin:0 0 5px}
.ss-update-notice-section p{font-size:13px;line-height:1.6;color:var(--ss-muted);margin:0;overflow-wrap:anywhere}
.ss-update-notice-learn{padding:4px 0;margin-top:6px;font-size:12px!important;font-weight:600!important;background:transparent;border:0;color:var(--ss-accent)}
.ss-update-notice-learn:hover{text-decoration:underline}
.ss-update-notice-footer{flex:none;display:flex;gap:22px;align-items:center;justify-content:space-between;padding:17px 26px max(17px,env(safe-area-inset-bottom,0px));border-top:1px solid var(--ss-outline);background:var(--ss-header-bg)}
.ss-update-notice-footer p{font-size:11px;line-height:1.55;color:var(--ss-muted);margin:0;max-width:310px}
.ss-update-notice-ack{flex:none;padding:10px 22px;font-weight:650!important;background:var(--ss-primary-bg,var(--ss-accent));color:var(--ss-primary-ink,var(--ss-accent-ink,#15131b));border:1px solid transparent}
.ss-update-notice-ack:hover{filter:brightness(1.08)}
.ss-update-notice-feedback{font-size:12px;color:var(--ss-muted);padding:12px 0 0;margin:0;border-top:1px solid var(--ss-outline)}
.ss-update-notice-trigger{position:relative}.ss-update-notice-trigger[data-update-unread="true"]::after{content:"";position:absolute;top:4px;right:4px;width:5px;height:5px;border-radius:50%;background:var(--ss-accent);pointer-events:none}
@keyframes ss-update-notice-enter{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}
@media(max-width:480px){.ss-update-notice-top{padding:14px 18px}.ss-update-notice-body{padding:22px 20px 14px}.ss-update-notice-section{gap:8px;grid-template-columns:22px minmax(0,1fr);padding:14px 0}.ss-update-notice-footer{padding:14px 18px max(14px,env(safe-area-inset-bottom,0px));gap:12px}.ss-update-notice-footer p{max-width:200px}.ss-update-notice-ack{padding:10px 16px}}
@media(prefers-reduced-motion:reduce){.ss-update-notice-dialog[open]{animation:none}.ss-update-notice-dialog button{transition:none}}
`
