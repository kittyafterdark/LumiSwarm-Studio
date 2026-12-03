const ACADEMY_ICON=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 9 10-5 10 5-10 5L2 9Zm4 2.2V17c3 2.8 9 2.8 12 0v-5.8M22 9v7"/></svg>`
const ACADEMY_STYLE=`
.ss-academy-title-row{display:flex;align-items:center;gap:7px;min-width:0;flex-wrap:wrap}
.ss-academy-title-row>:is(strong,h1,h2){min-width:0;margin:0;line-height:1.25}
.ss-academy-guide{display:inline-flex!important;align-items:center;gap:4px;flex:0 0 auto;white-space:nowrap;font:600 10px/1.2 system-ui,sans-serif!important;letter-spacing:0!important;text-transform:none!important;padding:4px 7px!important;min-height:24px;border:1px solid color-mix(in srgb,var(--ss-accent,#a99be8) 50%,transparent)!important;background:transparent!important;color:var(--ss-accent,#a99be8)!important;border-radius:999px!important;cursor:pointer}
.ss-academy-guide svg{width:13px!important;height:13px!important;flex:none;fill:none}
.ss-academy-guide[hidden],html[data-ss-academy-guides="hidden"] .ss-academy-guide{display:none!important}
.ss-academy-workspace-head{display:flex;align-items:center;gap:9px;min-width:0}
.ss-academy-workspace-head .ss-academy-mark{width:32px;height:32px;display:grid;place-items:center;flex:none;border:1px solid var(--ss-outline,#504862);border-radius:8px;color:var(--ss-accent,#a99be8);background:color-mix(in srgb,var(--ss-accent,#a99be8) 9%,transparent)}
.ss-academy-mark svg{width:17px;height:17px;fill:none;stroke:currentColor}
.ss-academy-workspace-copy{min-width:0;display:grid;gap:2px}
.ss-academy-workspace-copy :is(h1,h2,strong){font:650 14px/1.2 system-ui,sans-serif!important;letter-spacing:0!important;margin:0!important}
.ss-academy-workspace-copy p{font:11px/1.3 system-ui,sans-serif!important;color:var(--ss-muted,#b0a6bf);margin:0!important}
.ss-styles-header:has(.ss-academy-guide){display:flex;flex:none}.ss-styles-header .ss-academy-workspace-head{flex:1}
.ss-launcher-academy{grid-column:1/-1;justify-self:stretch}
.ss-academy-dialog{position:fixed!important;inset:0!important;margin:auto!important;padding:0!important;border:0!important;border-radius:0!important;width:100vw!important;height:100dvh!important;max-width:none!important;max-height:none!important;overflow:hidden!important;background:var(--ss-canvas-bg)!important;color:var(--ss-text)!important;font:13px/1.45 system-ui,sans-serif!important;box-sizing:border-box!important}
.ss-academy-dialog::backdrop{background:rgba(0,0,0,.65)}
.ss-academy-dialog[open]{display:flex;flex-direction:column}
.ss-academy-dialog *{box-sizing:border-box}
.ss-academy-shell-header{padding:10px 14px;display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--ss-border-subtle);background:var(--ss-header-bg);flex:none}
.ss-academy-shell-header strong{font-size:15px;color:var(--ss-text)}.ss-academy-shell-header small{color:var(--ss-muted);display:block;font-size:10px}.ss-academy-shell-header>div{flex:1;min-width:0}
.ss-academy-dialog .ss-academy-shell-header button[hidden]{display:none!important}
.ss-academy-shell-header button,.ss-academy-dialog .academy-button{border:1px solid var(--ss-outline);background:var(--ss-button-bg);color:var(--ss-button-ink);border-radius:var(--ss-control-radius);padding:8px 11px;font:600 12px/1.25 system-ui,sans-serif;cursor:pointer;min-height:34px}
.ss-academy-shell-header button:hover,.ss-academy-dialog .academy-button:hover{background:var(--ss-button-hover)}.ss-academy-dialog button.academy-button.primary:hover:not(:disabled){background:var(--ss-primary-hover)!important;color:var(--ss-primary-ink)!important}.ss-academy-dialog button.academy-button.primary{background:var(--ss-primary-bg)!important;color:var(--ss-primary-ink)!important;border:1px solid var(--ss-accent-line)!important;box-shadow:none!important;min-height:42px;padding:10px 16px!important;display:inline-flex!important;align-items:center;justify-content:center;gap:12px;text-align:center!important}.ss-academy-dialog button:focus-visible{outline:2px solid var(--ss-accent)!important;outline-offset:3px}.ss-academy-dialog button:disabled{opacity:.5;cursor:default}
.ss-academy-shell-body>*{animation:ss-academy-arrive .26s ease-out both}
@keyframes ss-academy-arrive{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.ss-academy-shell-body>*{animation:none}}
.ss-academy-shell-body{flex:1;min-height:0;overflow:auto;position:relative;display:flex;flex-direction:column}
.ss-academy-dialog iframe{width:100%!important;height:100%!important;min-height:0!important;flex:1;border:0!important;display:block}
/* The catalog is outside Studio's shell and shares the host's button cascade.
   Explicitly scope layout and typography to keep native host button resets out. */
.ss-academy-dialog .ss-academy-intro{padding:24px clamp(14px,3.5vw,30px) 12px;max-width:1020px;width:100%;margin:0 auto;display:grid;gap:20px;flex:none;min-width:0}
.ss-academy-dialog .ss-academy-hero{display:grid;gap:9px;padding:20px;border:1px solid var(--ss-outline);border-radius:var(--ss-panel-radius);background:linear-gradient(115deg,var(--ss-accent-soft),var(--ss-panel-bg) 72%);grid-template-columns:minmax(0,1fr) clamp(68px,12vw,126px);align-items:center}
.ss-academy-dialog .ss-academy-hero-copy{min-width:0;display:grid;gap:9px}
.ss-academy-dialog .ss-academy-mascot{display:block;width:100%;height:auto;max-height:126px;object-fit:contain;justify-self:end;filter:drop-shadow(0 4px 8px #0003)}
.ss-academy-dialog .ss-academy-kicker{display:block;font:650 10px/1.3 system-ui,sans-serif;letter-spacing:.13em;text-transform:uppercase;color:var(--ss-accent)}
.ss-academy-dialog .ss-academy-intro h2{font:650 clamp(22px,3vw,30px)/1.2 system-ui,sans-serif!important;margin:0!important;color:var(--ss-text)}
.ss-academy-dialog .ss-academy-intro p{font:400 13px/1.5 system-ui,sans-serif!important;margin:0!important;color:var(--ss-muted)}
.ss-academy-dialog .ss-academy-intro small{font:400 11px/1.45 system-ui,sans-serif!important;color:var(--ss-muted);display:block}
.ss-academy-dialog .ss-academy-progress{display:grid;gap:6px;margin-top:6px;max-width:390px}
.ss-academy-dialog .ss-academy-progress-label{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11px}
.ss-academy-dialog .ss-academy-progress progress{appearance:none;width:100%;height:5px;border:0;border-radius:999px;overflow:hidden;background:var(--ss-field-bg);accent-color:var(--ss-accent)}
.ss-academy-dialog .ss-academy-progress progress::-webkit-progress-bar{background:var(--ss-field-bg);border-radius:999px}.ss-academy-dialog .ss-academy-progress progress::-webkit-progress-value{background:var(--ss-accent);border-radius:999px}.ss-academy-dialog .ss-academy-progress progress::-moz-progress-bar{background:var(--ss-accent);border-radius:999px}
.ss-academy-dialog .ss-academy-section{display:grid;gap:10px;min-width:0}
.ss-academy-dialog .ss-academy-section-heading{display:flex;align-items:center;gap:10px}
.ss-academy-dialog .ss-academy-section-number{display:grid;place-items:center;width:32px;height:32px;border:1px solid var(--ss-outline);border-radius:8px;color:var(--ss-accent);font:600 12px/1 system-ui,sans-serif;flex:none}
.ss-academy-dialog .ss-academy-section-copy{min-width:0;display:grid;gap:2px}
.ss-academy-dialog .ss-academy-section-heading h3{font:650 15px/1.25 system-ui,sans-serif!important;margin:0!important;color:var(--ss-text)}
.ss-academy-dialog .ss-academy-section-heading p{font-size:11px!important;color:var(--ss-muted)}
.ss-academy-dialog .ss-academy-lesson-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;align-items:stretch}
.ss-academy-dialog button.academy-lesson-card{display:grid!important;grid-template-rows:auto auto 1fr auto;justify-items:start!important;align-items:start!important;align-content:start!important;gap:7px!important;width:100%;min-width:0;min-height:150px;height:auto!important;max-height:none!important;text-align:left!important;white-space:normal!important;padding:12px!important;border:1px solid var(--ss-outline)!important;border-radius:var(--ss-panel-radius)!important;background:var(--ss-panel-hi)!important;box-shadow:none!important;overflow-wrap:anywhere;letter-spacing:normal!important;text-transform:none!important;transition:background .15s,border-color .15s}
.ss-academy-dialog button.academy-lesson-card:hover{background:var(--ss-button-hover)!important;border-color:var(--ss-accent-line)!important}
.ss-academy-dialog button.academy-lesson-card:focus-visible{outline:2px solid var(--ss-accent)!important;outline-offset:2px}
.ss-academy-dialog button.academy-lesson-card[data-completed="true"]{border-color:var(--ss-accent-line)!important}
.ss-academy-dialog .ss-academy-lesson-mark{display:grid!important;place-items:center;width:28px;height:28px;border-radius:7px;background:var(--ss-accent-soft);color:var(--ss-accent)}
.ss-academy-dialog .ss-academy-lesson-mark svg{width:17px;height:17px;display:block}
.ss-academy-dialog [data-completed="true"] .ss-academy-lesson-mark{color:var(--ss-text);background:color-mix(in srgb,#369b75 22%,var(--ss-panel-bg))}
.ss-academy-dialog .ss-academy-lesson-title{display:block!important;font:650 13px/1.3 system-ui,sans-serif!important;color:var(--ss-text);white-space:normal!important}
.ss-academy-dialog .ss-academy-lesson-description{display:block!important;font:400 11px/1.45 system-ui,sans-serif!important;color:var(--ss-muted);white-space:normal!important}
.ss-academy-dialog .ss-academy-lesson-footer{display:flex!important;align-items:center;justify-content:space-between;gap:5px;width:100%;border-top:1px solid var(--ss-border-subtle);padding-top:7px;color:var(--ss-accent);font:550 10px/1.3 system-ui,sans-serif!important;text-align:left!important}
.ss-academy-dialog .ss-academy-lesson-arrow{font-size:15px;line-height:1}
.ss-academy-dialog .ss-academy-preferences{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--ss-border-subtle);padding-top:14px}
.ss-academy-dialog .ss-academy-preferences-copy{display:grid;gap:4px;flex:1 1 280px;min-width:0}
.ss-academy-dialog .ss-academy-intro-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.ss-academy-dialog .ss-academy-detail{max-width:740px;gap:14px}
.ss-academy-dialog .ss-academy-launch{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:18px;border:1px solid var(--ss-outline);border-radius:var(--ss-panel-radius);background:var(--ss-panel-hi);padding:18px}
.ss-academy-dialog .ss-academy-launch-copy{min-width:0;display:grid;gap:7px}.ss-academy-dialog .ss-academy-launch-copy strong{font-size:16px;font-weight:650;color:var(--ss-text)}
.ss-academy-dialog .ss-academy-launch-meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:2px}.ss-academy-dialog .ss-academy-launch-meta span{font-size:11px;color:var(--ss-muted);border:1px solid var(--ss-border-subtle);border-radius:999px;padding:3px 8px}
.ss-academy-dialog .ss-academy-action-arrow{font-size:18px;line-height:1}.ss-academy-dialog .ss-academy-detail .ss-academy-preferences{padding:14px 4px 0}
@media(max-width:520px){.ss-academy-dialog .ss-academy-launch{grid-template-columns:minmax(0,1fr);gap:12px;padding:14px}.ss-academy-dialog .ss-academy-launch .primary{width:100%;justify-content:space-between}}
.ss-academy-dialog .ss-academy-completion{width:min(100%,650px);margin:auto;padding:clamp(18px,3vw,28px);display:grid;gap:10px;justify-items:center;text-align:center;flex:none}
.ss-academy-dialog .ss-academy-recap{width:100%;display:grid;gap:7px;text-align:left;padding:16px;border:1px solid var(--ss-outline);border-radius:var(--ss-control-radius);background:var(--ss-panel-hi)}
.ss-academy-dialog .ss-academy-completion>.ss-academy-mascot{width:84px;justify-self:center}
.ss-academy-dialog .ss-academy-completion h2{font:700 clamp(25px,4vw,36px)/1.15 system-ui,sans-serif!important;margin:0!important;color:var(--ss-text);outline:none}
.ss-academy-dialog .ss-academy-completion h3{font:600 16px/1.3 system-ui,sans-serif!important;color:var(--ss-accent);margin:0!important}
.ss-academy-dialog .ss-academy-completion p{margin:0!important;color:var(--ss-muted);font:400 13px/1.5 system-ui,sans-serif}
.ss-academy-dialog .ss-academy-completion .ss-academy-progress{width:100%;padding:13px;border:1px solid var(--ss-border-subtle);border-radius:10px;background:var(--ss-panel-hi);margin:4px 0}
.ss-academy-dialog .ss-academy-completion .ss-academy-status[data-error="true"]{color:color-mix(in srgb,#e06464 45%,var(--ss-text))}
.ss-academy-dialog .ss-academy-completion-actions{display:flex;justify-content:center;flex-wrap:wrap;gap:8px;margin-top:4px;width:100%}
@media(max-width:850px){.ss-academy-dialog .ss-academy-lesson-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:520px){.ss-academy-dialog .ss-academy-lesson-grid{grid-template-columns:minmax(0,1fr)}.ss-academy-dialog button.academy-lesson-card{min-height:0;grid-template-columns:28px minmax(0,1fr);grid-template-rows:auto auto auto;column-gap:10px!important}.ss-academy-dialog .ss-academy-lesson-mark{grid-column:1;grid-row:1/3}.ss-academy-dialog .ss-academy-lesson-title,.ss-academy-dialog .ss-academy-lesson-description,.ss-academy-dialog .ss-academy-lesson-footer{grid-column:2}.ss-academy-dialog .ss-academy-hero{padding:14px;grid-template-columns:minmax(0,1fr) 66px;gap:8px}.ss-academy-dialog .ss-academy-intro{gap:16px;padding:14px}.ss-academy-dialog .ss-academy-intro-actions{width:100%}}
.ss-academy-status{min-height:18px;color:var(--ss-muted);font-size:12px}.ss-academy-status[hidden]{display:none!important}.ss-academy-status[data-error="true"]{color:color-mix(in srgb,#e06464 45%,var(--ss-text));padding:10px 12px;border:1px solid color-mix(in srgb,#e06464 40%,var(--ss-outline));border-radius:var(--ss-control-radius);background:color-mix(in srgb,#e06464 9%,var(--ss-panel-bg))}
.ss-academy-dialog .ss-academy-loading{display:grid;place-items:center;flex:1;min-height:0;padding:clamp(14px,4vw,30px)}
.ss-academy-dialog .ss-academy-loading-overlay{position:absolute;inset:0;z-index:1;background:var(--ss-canvas-bg);overflow:auto}
.ss-academy-dialog .ss-academy-loading-panel{display:grid;justify-items:center;text-align:center;gap:14px;width:min(100%,490px);padding:clamp(16px,4vw,30px);border:1px solid var(--ss-outline);border-radius:var(--ss-panel-radius);background:var(--ss-panel-hi)}
.ss-academy-dialog .ss-academy-loading-panel .ss-academy-mascot{width:84px;justify-self:center}.ss-academy-dialog .ss-academy-loading-copy{display:grid;gap:7px;min-width:0}
.ss-academy-dialog .ss-academy-loading-copy h2{font:650 clamp(19px,3vw,26px)/1.25 system-ui,sans-serif!important;margin:0!important;color:var(--ss-text)}.ss-academy-dialog .ss-academy-loading-panel p{font:400 12px/1.5 system-ui,sans-serif!important;margin:0!important;color:var(--ss-muted)}
.ss-academy-dialog .ss-academy-loading-panel progress{appearance:none!important;width:100%!important;height:7px!important;border:0!important;border-radius:999px!important;overflow:hidden;background:var(--ss-field-bg)!important;accent-color:var(--ss-accent)}
.ss-academy-dialog .ss-academy-loading-panel progress::-webkit-progress-bar{background:var(--ss-field-bg);border-radius:999px}.ss-academy-dialog .ss-academy-loading-panel progress::-webkit-progress-value{background:var(--ss-accent);border-radius:999px}.ss-academy-dialog .ss-academy-loading-panel progress::-moz-progress-bar{background:var(--ss-accent);border-radius:999px}
.ss-academy-dialog .ss-academy-loading-panel progress:not([value]){background:linear-gradient(90deg,var(--ss-field-bg),var(--ss-accent-soft),var(--ss-field-bg))!important}.ss-academy-dialog .ss-academy-loading-panel .ss-academy-load-phase{min-height:18px;color:var(--ss-text);font-size:11px!important}
@media(max-width:600px){.ss-academy-dialog{width:100vw!important;height:100dvh!important;border-radius:0!important;border:0!important}.ss-academy-shell-header{padding:7px 9px;gap:6px}.ss-academy-shell-header button{padding:7px 8px;font-size:11px}.ss-academy-guide{padding:4px 6px!important;min-height:28px}.ss-academy-workspace-head .ss-academy-mark{display:none}}
@media(max-width:480px){.ss-edit-heading .ss-academy-title-row,.ss-finalize-heading .ss-academy-title-row{gap:3px;flex-wrap:nowrap}.ss-edit-heading .ss-academy-title-row strong,.ss-finalize-heading .ss-academy-title-row strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ss-edit-heading .ss-academy-guide span,.ss-finalize-heading .ss-academy-guide span{display:none}.ss-edit-heading .ss-academy-guide,.ss-finalize-heading .ss-academy-guide{padding:4px!important}}
/* Courses use the same theme and card geometry as individual lessons. */
.ss-academy-dialog .ss-academy-section-heading .ss-academy-section-copy{flex:1}
.ss-academy-dialog button.ss-academy-take-course{flex:none;white-space:nowrap!important;color:var(--ss-accent)!important;border-color:var(--ss-accent-line)!important;background:var(--ss-accent-soft)!important}
.ss-academy-dialog button.ss-academy-take-course:hover{background:var(--ss-button-hover)!important}
.ss-academy-dialog .ss-academy-course-route{list-style:none;padding:10px 13px;margin:0;width:100%;display:grid;gap:7px;text-align:left;background:var(--ss-panel-hi);border:1px solid var(--ss-border-subtle);border-radius:var(--ss-control-radius)}
.ss-academy-dialog .ss-academy-course-route li{display:flex;align-items:center;gap:9px;font:500 12px/1.35 system-ui,sans-serif;color:var(--ss-muted)}
.ss-academy-dialog .ss-academy-course-route li[data-state="done"]{color:var(--ss-text)}
.ss-academy-dialog .ss-academy-course-step{display:grid;place-items:center;width:23px;height:23px;border-radius:50%;border:1px solid var(--ss-outline);flex:none;font-size:11px}
.ss-academy-dialog [data-state="done"] .ss-academy-course-step{background:var(--ss-accent-soft);color:var(--ss-accent);border-color:var(--ss-accent-line)}
@media(max-width:520px){.ss-academy-dialog .ss-academy-section-heading{flex-wrap:wrap}.ss-academy-dialog .ss-academy-section-heading .ss-academy-section-copy{flex:1 1 calc(100% - 45px)}.ss-academy-dialog button.ss-academy-take-course{margin-left:42px}}
`
