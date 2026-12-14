const CSS = `
.dx-root{
  --dx-surface:#fff;--dx-canvas:#f1f2f0;--dx-text:#1d2022;--dx-muted:#626a6e;--dx-line:#dde0dc;
  --dx-hover:#f0f2ee;--dx-press:#e3e7df;--dx-accent:#2563a8;--dx-on-accent:#fff;--dx-soft:#e3edf8;
  --dx-danger:#b3261e;--dx-paper-strip:#fff;--dx-radius:6px;--dx-shadow:0 8px 28px rgba(20,24,20,.16),0 1px 3px rgba(20,24,20,.12);
  --dx-font:inherit;
  display:flex;flex-direction:column;position:relative;width:100%;height:100%;min-height:0;min-width:0;
  background:var(--dx-canvas);color:var(--dx-text);font-family:var(--dx-font);font-size:13px;line-height:1.4;
  text-align:start;-webkit-text-size-adjust:100%;
}
.dx-root[data-theme="dark"]{
  --dx-surface:#202325;--dx-canvas:#141617;--dx-text:#eceeea;--dx-muted:#a0a7aa;--dx-line:#383d3f;
  --dx-hover:#2b2f31;--dx-press:#373c3e;--dx-accent:#7db2ea;--dx-on-accent:#0d1a28;--dx-soft:#24384d;
  --dx-danger:#ff9d94;--dx-paper-strip:#4a5053;--dx-shadow:0 8px 28px rgba(0,0,0,.5);color-scheme:dark;
}
@media (prefers-color-scheme:dark){.dx-root[data-theme="auto"]{
  --dx-surface:#202325;--dx-canvas:#141617;--dx-text:#eceeea;--dx-muted:#a0a7aa;--dx-line:#383d3f;
  --dx-hover:#2b2f31;--dx-press:#373c3e;--dx-accent:#7db2ea;--dx-on-accent:#0d1a28;--dx-soft:#24384d;
  --dx-danger:#ff9d94;--dx-paper-strip:#4a5053;--dx-shadow:0 8px 28px rgba(0,0,0,.5);color-scheme:dark;
}}
.dx-root *{box-sizing:border-box}
.dx-root [hidden]{display:none!important}
.dx-root button,.dx-root input,.dx-root textarea{font:inherit;color:inherit;letter-spacing:inherit}
.dx-root :is(button,input,textarea,[tabindex]):focus{outline:none}
.dx-root :is(button,[tabindex],a):focus-visible{outline:2px solid var(--dx-accent);outline-offset:-2px}
.dx-icon{flex:none;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.dx-grow{flex:1}

.dx-top{flex:none;background:var(--dx-surface);border-bottom:1px solid var(--dx-line)}
.dx-head{display:flex;align-items:center;gap:16px;height:34px;padding:4px 8px 0}
.dx-menubar{display:flex;gap:2px;min-width:0;overflow-x:auto;scrollbar-width:none}
.dx-dock{min-width:0}
.dx-dock .dx-float{position:static;max-width:100%;padding:0;border:0;border-radius:0;box-shadow:none;background:none}
.dx-head .dx-dock{padding-left:14px;border-left:1px solid var(--dx-line)}
.dx-head .dx-dock:empty{display:none}
.dx-head[data-bare]{height:0;padding:0}
.dx-head[data-bare] .dx-dock{position:absolute;left:50%;bottom:42px;transform:translateX(-50%);max-width:calc(100% - 16px);z-index:8;padding:3px;border:1px solid var(--dx-line);border-radius:10px;background:var(--dx-surface);box-shadow:var(--dx-shadow)}
.dx-menu-button{flex:none;border:0;background:none;padding:4px 9px;border-radius:var(--dx-radius);cursor:default}
.dx-menu-button:hover,.dx-menu-button[aria-expanded="true"]{background:var(--dx-hover)}
.dx-toolbar{padding:5px 8px 6px}
.dx-toolbar-row{display:flex;align-items:center;gap:9px;min-width:0}
.dx-group-bar{display:flex;align-items:center;gap:1px;flex:none;position:relative}
.dx-toolbar-row>.dx-group-bar+.dx-group-bar::before{content:"";position:absolute;left:-5px;top:6px;bottom:6px;width:1px;background:var(--dx-line)}

.dx-button,.dx-select{
  display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none;min-width:28px;height:30px;padding:0 5px;
  border:0;border-radius:var(--dx-radius);background:none;white-space:nowrap;cursor:default;user-select:none;
}
.dx-button:hover{background:var(--dx-hover)}
.dx-button:active{background:var(--dx-press)}
.dx-button[aria-pressed="true"],.dx-button[aria-expanded="true"]{background:var(--dx-soft);color:var(--dx-accent)}
.dx-button[aria-disabled="true"],.dx-select:disabled{opacity:.35;background:none}
.dx-button-text{padding:0 4px;font-weight:500}
.dx-button.dx-danger{color:var(--dx-danger)}
.dx-button.dx-primary{background:var(--dx-accent);color:var(--dx-on-accent);padding:0 12px}
.dx-button.dx-primary:hover{filter:brightness(1.07)}
.dx-button.dx-accent{background:var(--dx-soft);color:var(--dx-accent)}
.dx-split{display:inline-flex;border-radius:var(--dx-radius)}
.dx-split:hover{background:var(--dx-hover)}
.dx-split .dx-button:first-child{border-radius:var(--dx-radius) 0 0 var(--dx-radius);position:relative}
.dx-button.dx-arrow{min-width:16px;padding:0 2px;border-radius:0 var(--dx-radius) var(--dx-radius) 0}
.dx-arrow .dx-icon{width:12px;height:12px}
.dx-button.dx-icon-menu{gap:1px;padding:0 4px}
.dx-colour-bar{position:absolute;left:7px;right:7px;bottom:4px;height:3px;border-radius:1px;background:var(--swatch);box-shadow:0 0 0 .5px var(--dx-line)}

.dx-select{justify-content:space-between;width:100%;min-width:0;padding:0 8px;background:var(--dx-surface);box-shadow:inset 0 0 0 1px var(--dx-line)}
.dx-select:hover{background:var(--dx-hover)}
.dx-select-text{overflow:hidden;text-overflow:ellipsis;min-width:0}
.dx-select[data-empty] .dx-select-text{color:var(--dx-muted)}
.dx-select.dx-bare{box-shadow:none;background:none}
.dx-select.dx-bare:hover,.dx-select.dx-bare[aria-expanded="true"]{background:var(--dx-hover)}
.dx-select[data-off]{opacity:.35}
.dx-style-select{width:110px}.dx-font-select{width:120px}
.dx-size-group{display:inline-flex;align-items:center}
.dx-size-group .dx-button{min-width:24px;padding:0 3px}
.dx-size{width:40px;height:26px;border:1px solid var(--dx-line);border-radius:var(--dx-radius);background:var(--dx-surface);text-align:center;padding:0}
.dx-size:focus{border-color:var(--dx-accent)}

.dx-layer,.dx-panel,.dx-tip,.dx-toast{position:fixed;inset:auto;margin:0;border:0;color:var(--dx-text);font-size:13px}
.dx-layer{background:var(--dx-surface);border:1px solid var(--dx-line);border-radius:10px;box-shadow:var(--dx-shadow);padding:6px;overflow:auto;overscroll-behavior:contain;max-width:calc(100vw - 16px);z-index:1000;scrollbar-width:thin}
.dx-tip{display:flex;gap:8px;align-items:center;padding:5px 8px;border-radius:6px;background:#1d2022;color:#fff;font-size:12px;pointer-events:none;max-width:280px;overflow:hidden}
.dx-tip kbd{color:#b9c0bc;font:inherit}
.dx-toast{left:50%;bottom:48px;transform:translateX(-50%);padding:9px 14px;border-radius:8px;background:#1d2022;color:#fff;box-shadow:var(--dx-shadow);max-width:calc(100vw - 32px)}

.dx-menu{display:flex;flex-direction:column;min-width:200px}
.dx-menu-item{display:flex;align-items:center;gap:10px;min-height:30px;padding:4px 8px;border:0;border-radius:var(--dx-radius);background:none;text-align:start;cursor:default}
.dx-menu-item:focus,.dx-menu-item[aria-expanded="true"]{background:var(--dx-hover);outline:none!important}
.dx-menu-item[aria-disabled="true"]{opacity:.4}
.dx-menu-item.dx-danger{color:var(--dx-danger)}
.dx-menu-icon{width:16px;height:16px;flex:none;color:var(--dx-muted)}
.dx-danger .dx-menu-icon{color:inherit}
.dx-menu-text{flex:1}
.dx-menu-item kbd{font:inherit;font-size:12px;color:var(--dx-muted);padding-left:16px}
.dx-menu-line{height:1px;margin:5px 8px;background:var(--dx-line)}

.dx-list-box{display:flex;flex-direction:column;gap:6px;min-width:200px}
.dx-list{max-height:320px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.dx-list:focus-visible{outline:none!important}
.dx-list-group{padding:8px 8px 4px;font-size:11.5px;font-weight:600;color:var(--dx-muted)}
.dx-option{display:flex;align-items:center;gap:8px;min-height:30px;padding:4px 8px;border-radius:var(--dx-radius);cursor:default}
.dx-option[data-active],.dx-size-list .dx-option:hover{background:var(--dx-hover)}
.dx-option[aria-selected="true"]{font-weight:600}
.dx-option>.dx-icon{color:var(--dx-muted)}
.dx-option-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dx-option-hint{color:var(--dx-muted);font-size:12px;font-weight:400;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dx-list-empty{padding:12px 8px;color:var(--dx-muted)}
.dx-size-list{min-width:60px}.dx-size-list .dx-option{justify-content:center}
.dx-choice-layer{width:300px}

.dx-input{width:100%;height:30px;padding:0 8px;border:1px solid var(--dx-line);border-radius:var(--dx-radius);background:var(--dx-surface)}
textarea.dx-input{height:auto;min-height:64px;padding:6px 8px;resize:vertical}
.dx-input::placeholder{color:var(--dx-muted);opacity:.85}
.dx-input:focus{border-color:var(--dx-accent);box-shadow:0 0 0 1px var(--dx-accent)}
.dx-input[aria-invalid="true"]{border-color:var(--dx-danger);box-shadow:0 0 0 1px var(--dx-danger)}
.dx-number{display:flex;position:relative;width:100%;min-width:76px}
.dx-number .dx-input{padding-right:44px;font-variant-numeric:tabular-nums}
.dx-suffix{position:absolute;right:20px;top:0;line-height:30px;color:var(--dx-muted);pointer-events:none;font-size:12px}
.dx-steps{position:absolute;right:2px;top:2px;bottom:2px;width:16px;display:flex;flex-direction:column}
.dx-step{flex:1;display:grid;place-items:center;border:0;background:none;padding:0;border-radius:3px;color:var(--dx-muted);overflow:hidden}
.dx-step:hover{background:var(--dx-press)}
.dx-segments{display:flex;padding:2px;gap:2px;border-radius:8px;background:var(--dx-hover);width:100%}
.dx-segment{flex:1;min-width:30px;min-height:26px;display:grid;place-items:center;border:0;border-radius:var(--dx-radius);background:none;padding:2px 8px;cursor:default}
.dx-segment:hover{background:var(--dx-press)}
.dx-segment[aria-checked="true"]{background:var(--dx-surface);box-shadow:0 1px 2px rgba(20,24,20,.16);font-weight:600}
.dx-checkbox{display:flex;align-items:flex-start;gap:8px;padding:3px 0;cursor:default}
.dx-check{flex:none;width:16px;height:16px;margin:1px 0 0;accent-color:var(--dx-accent)}
.dx-field{display:flex;flex-direction:column;gap:4px;flex:1;min-width:0}
.dx-field-label{font-size:12px;color:var(--dx-muted)}
.dx-hint{margin:0;color:var(--dx-muted);font-size:12.5px}

.dx-colours{width:262px;display:flex;flex-direction:column;gap:8px;padding:4px}
.dx-swatches{display:grid;grid-template-columns:repeat(10,1fr);gap:4px}
.dx-swatch{aspect-ratio:1;border:0;border-radius:5px;padding:0;background:var(--swatch);box-shadow:inset 0 0 0 1px rgba(0,0,0,.14);cursor:default}
.dx-swatch:hover{transform:scale(1.12)}
.dx-swatch[aria-pressed="true"]{outline:2px solid var(--dx-accent);outline-offset:1px}
.dx-swatch:focus-visible{outline-offset:1px!important}
.dx-none{width:100%;justify-content:flex-start}
.dx-colour-custom{display:flex;gap:6px}
.dx-native-colour{flex:none;width:32px;height:30px;padding:2px;border:1px solid var(--dx-line);border-radius:var(--dx-radius);background:none}
.dx-colour-chip{flex:none;width:16px;height:16px;border-radius:4px;background:var(--swatch);box-shadow:inset 0 0 0 1px rgba(0,0,0,.18)}
.dx-colour-chip[data-none]{background:linear-gradient(to top right,transparent 46%,var(--dx-danger) 46% 54%,transparent 54%)}
.dx-colour-chip+.dx-select-text{flex:1;text-align:start}

.dx-presets{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:4px}
.dx-presets-box{width:292px}
.dx-preset{display:flex;flex-direction:column;gap:3px;min-width:0;padding:8px 6px;border:1px solid var(--dx-line);border-radius:8px;background:var(--dx-surface);color:var(--dx-text)}
.dx-preset:hover{border-color:var(--dx-muted)}
.dx-preset[aria-pressed="true"]{border-color:var(--dx-accent);box-shadow:0 0 0 1px var(--dx-accent)}
.dx-preset-line{display:flex;align-items:center;gap:4px;font-size:9.5px;line-height:12px}
.dx-preset-line b{font-weight:500;white-space:nowrap}
.dx-preset-line i{flex:1;min-width:8px;height:2px;background:var(--dx-line)}

.dx-style-layer{width:280px}
.dx-style-list{max-height:400px;overflow:auto;scrollbar-width:thin}
.dx-style-row{display:flex;align-items:center;border-radius:var(--dx-radius)}
.dx-style-row:hover,.dx-style-row:focus-within{background:var(--dx-hover)}
.dx-style-row[data-selected]{background:var(--dx-soft)}
.dx-root .dx-style-apply{flex:1;min-width:0;min-height:36px;padding:4px 10px;border:0;background:none;text-align:start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:default;line-height:1.25}
.dx-root .dx-style-apply:focus-visible{outline:none}
.dx-style-row:focus-within{background:var(--dx-hover)}
.dx-style-edit{opacity:0}
.dx-style-row:hover .dx-style-edit,.dx-style-row:focus-within .dx-style-edit{opacity:1}
.dx-style-rest summary{padding:8px 10px;color:var(--dx-muted);cursor:default}

.dx-table-picker{padding:4px}
.dx-table-grid{padding:4px;display:grid;grid-template-columns:repeat(10,20px);gap:3px}
.dx-table-cell{height:20px;border:1px solid var(--dx-line);border-radius:3px}
.dx-table-cell[data-on]{background:var(--dx-soft);border-color:var(--dx-accent)}
.dx-table-caption{padding-top:8px;text-align:center;font-variant-numeric:tabular-nums}
.dx-symbols{width:300px;padding:4px}
.dx-symbol-grid{display:grid;grid-template-columns:repeat(10,1fr);margin-bottom:8px}
.dx-symbol{height:29px;padding:0;border:0;border-radius:5px;background:none;font-size:16px!important}
.dx-symbol:hover{background:var(--dx-hover)}
.dx-link-form{display:flex;flex-direction:column;gap:8px;width:320px;max-width:100%;padding:6px}
.dx-row{display:flex;gap:10px;align-items:flex-end}
.dx-end{justify-content:flex-end}
.dx-count{width:240px;padding:4px 6px}
.dx-count-line{display:flex;justify-content:space-between;padding:3px 0;font-variant-numeric:tabular-nums}
.dx-spill{display:flex;flex-wrap:wrap;gap:6px;max-width:330px}
.dx-rule{width:290px;display:flex;flex-direction:column;gap:10px;padding:8px}

.dx-panel{display:flex;flex-direction:column;width:344px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);background:var(--dx-surface);border:1px solid var(--dx-line);border-radius:12px;box-shadow:var(--dx-shadow);padding:0;overflow:hidden;z-index:900}
.dx-panel-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 8px 8px 16px;cursor:move;touch-action:none;user-select:none}
.dx-panel-title{margin:0;font-size:15px;font-weight:600;line-height:1.3;color:inherit;font-family:inherit}
.dx-panel-body{flex:1;min-height:0;display:flex;flex-direction:column;gap:14px;padding:4px 16px 16px;overflow:auto;scrollbar-width:thin}
.dx-panel-foot{display:flex;justify-content:flex-end;gap:8px;padding:10px 12px;border-top:1px solid var(--dx-line)}
.dx-group{display:flex;flex-direction:column;gap:8px}
.dx-group-title{margin:0;font-size:12.5px;font-weight:600;line-height:1.3;color:var(--dx-text);font-family:inherit}
.dx-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:8px 12px}
.dx-stack{display:flex;flex-direction:column;gap:2px;flex:1}
.dx-stack .dx-button{justify-content:flex-start;padding:0 10px}
.dx-borders-row{align-items:center;gap:18px}

.dx-edges{position:relative;flex:none;width:132px;height:108px;margin:4px 10px;background:var(--dx-hover);border-radius:3px;display:grid;place-items:center;color:var(--dx-line)}
.dx-edges-text{align-self:center}
.dx-edge{position:absolute;border:0;padding:0;background:none;border-radius:4px}
.dx-edge::after{content:"";position:absolute;background:var(--dx-line);border-radius:1px}
.dx-edge:hover{background:var(--dx-soft)}
.dx-edge[aria-pressed="true"]::after{background:var(--dx-text)}
.dx-edge-top,.dx-edge-bottom,.dx-edge-insideH{left:8px;right:8px;height:18px}
.dx-edge-left,.dx-edge-right,.dx-edge-insideV{top:8px;bottom:8px;width:18px}
.dx-edge-top{top:-9px}.dx-edge-bottom{bottom:-9px}.dx-edge-insideH{top:calc(50% - 9px)}
.dx-edge-left{left:-9px}.dx-edge-right{right:-9px}.dx-edge-insideV{left:calc(50% - 9px)}
.dx-edge-top::after,.dx-edge-bottom::after,.dx-edge-insideH::after{left:-6px;right:-6px;top:8px;height:2px}
.dx-edge-left::after,.dx-edge-right::after,.dx-edge-insideV::after{top:-6px;bottom:-6px;left:8px;width:2px}
.dx-edges-cells .dx-edge-insideH{left:20px;right:20px}.dx-edges-cells .dx-edge-insideV{top:20px;bottom:20px}
.dx-edges-cells .dx-edge-insideH::after{left:-18px;right:-18px}.dx-edges-cells .dx-edge-insideV::after{top:-18px;bottom:-18px}

.dx-looks{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.dx-look{display:flex;flex-direction:column;align-items:center;gap:4px;min-width:0;padding:6px 2px;border:1px solid var(--dx-line);border-radius:8px;background:none;font-size:11px!important}
.dx-look:hover{border-color:var(--dx-accent)}
.dx-look-table{display:grid;grid-template-columns:repeat(3,12px);grid-auto-rows:8px}
.dx-look-table i{border:0 solid var(--dx-muted)}
.dx-look-table[data-look="grid"] i,.dx-look-table[data-look="header"] i,.dx-look-table[data-look="striped"] i{border-width:.5px}
.dx-look-table[data-look="header"] i:nth-child(-n+3){background:var(--dx-muted)}
.dx-look-table[data-look="striped"] i:nth-child(n+4):nth-child(-n+6),.dx-look-table[data-look="striped"] i:nth-child(-n+3){background:var(--dx-line)}
.dx-look-table[data-look="lines"] i{border-bottom-width:1px}

.dx-middle{flex:1;min-height:0;display:flex;position:relative}
.dx-center{flex:1;min-width:0;min-height:0;display:grid;grid-template:0 1fr/0 1fr}
.dx-root[data-ruler] .dx-center{grid-template:22px 1fr/22px 1fr}
.dx-ruler-corner{grid-area:1/1;background:var(--dx-surface)}
.dx-ruler{position:relative;overflow:hidden;background:var(--dx-surface);user-select:none;touch-action:none}
.dx-ruler-x{grid-area:1/2;border-bottom:1px solid var(--dx-line)}
.dx-ruler-y{grid-area:2/1;border-right:1px solid var(--dx-line)}
.dx-root:not([data-ruler]) :is(.dx-ruler,.dx-ruler-corner){visibility:hidden}
.dx-ruler-canvas{position:absolute;inset:0;width:100%;height:100%}
.dx-grip{position:absolute}
.dx-ruler-x .dx-grip{left:var(--at)}.dx-ruler-y .dx-grip{top:var(--at)}
.dx-grip-left,.dx-grip-right{top:0;bottom:0;width:22px;cursor:ew-resize}
.dx-grip-left{margin-left:-19px}.dx-grip-right{margin-left:-3px}
.dx-grip-top,.dx-grip-bottom{left:0;right:0;height:10px;margin-top:-5px;cursor:ns-resize}
.dx-grip-left:hover{border-right:2px solid var(--dx-accent)}.dx-grip-right:hover{border-left:2px solid var(--dx-accent)}
.dx-grip:is(.dx-grip-top,.dx-grip-bottom):hover{background:linear-gradient(transparent 4px,var(--dx-accent) 4px 6px,transparent 6px)}
.dx-grip:is(.dx-grip-first,.dx-grip-hanging,.dx-grip-indent,.dx-grip-end){width:11px;margin-left:-5.5px;background:var(--dx-accent);cursor:ew-resize;z-index:1}
.dx-grip-first{top:0;height:8px;clip-path:polygon(0 0,100% 0,100% 45%,50% 100%,0 45%)}
.dx-grip-hanging{top:10px;height:7px;clip-path:polygon(50% 0,100% 80%,100% 100%,0 100%,0 80%)}
.dx-grip-indent{top:17px;height:4px}
.dx-grip-end{top:11px;height:10px;clip-path:polygon(50% 0,100% 55%,100% 100%,0 100%,0 55%)}
.dx-grip-tab{top:8px;width:12px;height:12px;margin-left:-2px;cursor:ew-resize;z-index:1;background:linear-gradient(var(--dx-text),var(--dx-text)) 2px 2px/2px 8px no-repeat,linear-gradient(var(--dx-text),var(--dx-text)) 2px 8px/7px 2px no-repeat}
.dx-guide{position:absolute;z-index:5;pointer-events:none;border:0 dashed var(--dx-accent)}
.dx-guide[data-axis="x"]{top:0;bottom:0;left:var(--at);border-left-width:1px}
.dx-guide[data-axis="y"]{left:0;right:0;top:var(--at);border-top-width:1px}
.dx-guide span{position:absolute;left:6px;top:6px;padding:2px 7px;border-radius:5px;background:var(--dx-accent);color:var(--dx-on-accent);font-size:12px;white-space:nowrap}

.dx-stage{grid-area:2/2;position:relative;min-width:0;min-height:0;overflow:hidden}
.dx-stage>.docier-editor{position:absolute!important;inset:0;overflow:auto!important;scrollbar-width:thin}
.dx-stage .docier-editor-surface{display:flex;justify-content:center;width:max-content;min-width:100%;padding:20px 16px 48px}
.dx-root[data-painting] .docier-editor{cursor:copy}
.dx-floats{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:4}
.dx-cell-grips{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:3}
.dx-cell-grip{position:absolute;left:0;top:0;border-radius:3px;background:var(--dx-press);pointer-events:auto;cursor:pointer}
.dx-cell-grip:hover{background:var(--dx-accent)}
.dx-cell-plus{position:absolute;left:0;top:0;display:grid;place-items:center;padding:0;border:0;border-radius:50%;background:var(--dx-accent);color:var(--dx-on-accent)!important;pointer-events:auto;cursor:pointer}
.dx-cell-line{position:absolute;left:0;top:0;background:var(--dx-accent)}
.dx-float{position:absolute;left:0;top:0;display:flex;align-items:center;gap:1px;max-width:calc(100% - 12px);overflow-x:auto;scrollbar-width:none;padding:3px;border:1px solid var(--dx-line);border-radius:9px;background:var(--dx-surface);box-shadow:0 3px 14px rgba(20,24,20,.14);pointer-events:auto}
.dx-bar-line{flex:none;width:1px;height:18px;margin:0 4px;background:var(--dx-line)}
.dx-region-name{padding:0 8px;font-weight:600;white-space:nowrap}
.dx-link-url{max-width:240px;padding:0 8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dx-accent)}
.dx-chip-card .dx-select{width:128px;margin:0 4px}
.dx-chip-text{display:flex;flex-direction:column;min-width:0;max-width:230px;padding:2px 8px}
.dx-chip-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dx-chip-note{font-size:12px;color:var(--dx-muted)}
.dx-chip-note:empty{display:none}
.dx-chip-note[data-bad]{color:var(--dx-danger)}

.dx-find{position:absolute;top:10px;right:18px;z-index:6;display:flex;flex-direction:column;gap:6px;width:420px;max-width:calc(100% - 20px);padding:8px;border:1px solid var(--dx-line);border-radius:10px;background:var(--dx-surface);box-shadow:var(--dx-shadow)}
.dx-find .dx-row{gap:3px;align-items:center}
.dx-find .dx-input{flex:1;width:0}
.dx-find-count{min-width:48px;padding:0 6px;color:var(--dx-muted);font-size:12px;white-space:nowrap;text-align:center}

.dx-side{flex:none;width:292px;min-height:0;display:flex;flex-direction:column;background:var(--dx-surface)}
.dx-side-right{border-left:1px solid var(--dx-line)}
.dx-side-left{width:230px;border-right:1px solid var(--dx-line)}
.dx-side-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px}
.dx-side-head h2{margin:0;font-size:14px;font-weight:600;font-family:inherit;line-height:1.3}
.dx-side-view{flex:1;min-height:0;display:flex;flex-direction:column}
.dx-side-fixed{padding:0 12px 8px;display:flex;flex-direction:column;gap:8px}
.dx-side-tip{padding:10px 12px;border-top:1px solid var(--dx-line)}
.dx-side-foot{padding:10px 12px;border-top:1px solid var(--dx-line);display:flex;flex-direction:column;gap:6px}
.dx-fields{flex:1;min-height:0;overflow:auto;padding:0 6px 8px;scrollbar-width:thin}
.dx-fields .dx-group-title{padding:10px 6px 4px;color:var(--dx-muted);font-size:11.5px}
.dx-field-item{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;padding:4px 6px;border:0;border-radius:var(--dx-radius);background:none;text-align:start;cursor:grab}
.dx-field-item:hover{background:var(--dx-hover)}
.dx-field-item>.dx-icon{color:var(--dx-muted)}
.dx-problems{padding:7px 10px;border:1px solid currentColor;border-radius:var(--dx-radius);background:none;color:var(--dx-danger)!important;text-align:start}
.dx-outline-list{flex:1;min-height:0;overflow:auto;padding:0 6px 12px}
.dx-outline-item{display:block;width:100%;padding:5px 8px 5px calc(8px + var(--level) * 12px);border:0;border-radius:var(--dx-radius);background:none;text-align:start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dx-outline-item:hover{background:var(--dx-hover)}
.dx-outline-item[aria-current]{color:var(--dx-accent);font-weight:600}
.dx-outline-list .dx-hint{padding:8px}

.dx-fill{flex:1;min-height:0;display:flex;flex-direction:column}
.dx-fill-head{display:flex;align-items:center;justify-content:space-between;min-height:34px;padding:0 12px}
.dx-fill-progress{font-variant-numeric:tabular-nums}
.dx-fill-track{flex:none;height:3px;margin:4px 12px 8px;border-radius:2px;background:var(--dx-line);overflow:hidden}
.dx-fill-track i{display:block;height:100%;width:var(--done);background:var(--dx-accent);transition:width .2s}
.dx-fill-fields{flex:1;min-height:0;overflow:auto;padding:4px 12px 16px;display:flex;flex-direction:column;gap:12px;scrollbar-width:thin}
.dx-fill-field{display:flex;flex-direction:column;gap:4px}
.dx-fill-field[data-empty]>.dx-field-label::after{content:" •";color:var(--dx-danger)}
.dx-fill-field .dx-input:disabled{background:var(--dx-hover);color:var(--dx-muted)}
.dx-fill-image{display:flex;align-items:center;gap:8px}
.dx-fill-image img{width:56px;height:56px;object-fit:contain;border:1px solid var(--dx-line);border-radius:var(--dx-radius);background:#fff}
.dx-rows{display:flex;flex-direction:column;gap:8px;align-items:stretch}
.dx-row-card{display:flex;flex-direction:column;gap:8px;padding:8px 10px 10px;border:1px solid var(--dx-line);border-radius:8px}
.dx-row-card-head{display:flex;align-items:center;justify-content:space-between;font-weight:600}

.dx-status{flex:none;display:flex;align-items:center;gap:4px;height:30px;padding:0 8px;border-top:1px solid var(--dx-line);background:var(--dx-surface);color:var(--dx-muted);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}
.dx-status .dx-button{height:24px;min-width:26px}
.dx-status-page{padding:0 6px}
.dx-zoom-value{min-width:56px}

@media (max-width:860px){
  .dx-head .dx-dock{position:absolute;left:50%;bottom:42px;transform:translateX(-50%);max-width:calc(100% - 16px);width:max-content;z-index:8;padding:3px;border:1px solid var(--dx-line);border-radius:10px;background:var(--dx-surface);box-shadow:var(--dx-shadow)}
}
@media (max-width:720px){
  .dx-side{position:absolute;inset:0 0 0 auto;width:min(320px,100%);z-index:7;box-shadow:var(--dx-shadow)}
  .dx-side-left{inset:0 auto 0 0}
  .dx-middle{flex-direction:column}
  .dx-side-right{position:static;width:auto;flex:0 0 58%;border-left:0;border-top:1px solid var(--dx-line)}
  .dx-root[data-ruler] .dx-center{grid-template:0 1fr/0 1fr}
  .dx-toolbar .dx-accent .dx-button-text{display:none}
  .dx-font-select{width:104px}.dx-style-select{width:96px}
}
@media (pointer:coarse){
  .dx-button,.dx-menu-item,.dx-option{min-height:38px;min-width:36px}
  .dx-toolbar .dx-button,.dx-float .dx-button{height:38px}
  .dx-input{font-size:16px!important;height:38px}
}
@media (prefers-reduced-motion:no-preference){
  .dx-layer{animation:dx-in .1s ease-out}
  @keyframes dx-in{from{opacity:0;translate:0 -3px}}
}
@media (prefers-reduced-motion:reduce){.dx-root *{transition:none!important;animation:none!important}}
@media print{.dx-top,.dx-status,.dx-side,.dx-ruler,.dx-ruler-corner,.dx-floats{display:none!important}}
`;

const ATTRIBUTE = 'data-docier-ui';

export const renderStyles = (): string => CSS.trim();

export const injectStyles = (owner: Document): void => {
  if (owner.querySelector(`style[${ATTRIBUTE}]`) !== null) return;
  const style = owner.createElement('style');
  style.setAttribute(ATTRIBUTE, '');
  style.textContent = renderStyles();
  owner.head.prepend(style);
};
