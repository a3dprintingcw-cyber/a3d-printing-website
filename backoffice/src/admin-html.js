// The back office UI. One file, no build step, no framework, served by the
// Worker at /admin. It talks to /api/admin/* and inherits the look of the
// public site so it does not feel like a different product.
//
// Written with String.raw so the HTML can be pasted as-is; note that the
// inline script deliberately avoids backticks for the same reason.

export const ADMIN_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>A3D back office</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="https://a3dprinting.com/assets/img/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="A3D Office">
<meta name="theme-color" content="#07090a">
<link rel="icon" type="image/png" href="/assets/img/favicon-32.png">
<style>
  :root {
    --blue:#1e5fd6; --blue-dark:#133f96; --blue-light:#eaf0fe;
    --ink:#14161a; --ink-soft:#4a4f58; --paper:#ffffff; --paper-soft:#f4f6fb;
    --card:#fff; --border:#e3e7ef; --ok:#17a34a; --warn:#b8770b; --bad:#dc2626;
    --radius:14px; color-scheme: light;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --blue:#4d84ff; --blue-dark:#83a9ff; --blue-light:#17233f;
      --ink:#f2f4f8; --ink-soft:#b7bec9; --paper:#0d0f13; --paper-soft:#14171d;
      --card:#171a21; --border:#262b34; color-scheme: dark;
    }
  }
  * { box-sizing:border-box; }
  body { margin:0; font-family:"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
         background:var(--paper); color:var(--ink); -webkit-font-smoothing:antialiased; }
  a { color:inherit; }
  .layout { display:grid; grid-template-columns:220px 1fr; min-height:100vh; }
  .side { border-right:1px solid var(--border); background:var(--paper-soft); padding:22px 16px; }
  .brand { font-weight:800; letter-spacing:-.02em; font-size:18px; margin-bottom:22px; }
  .brand span { color:var(--blue); }
  .nav a { display:block; padding:10px 12px; border-radius:10px; text-decoration:none;
           font-weight:600; font-size:14.5px; color:var(--ink-soft); }
  .nav a:hover { background:var(--card); color:var(--ink); }
  .nav a.on { background:var(--blue); color:#fff; }
  .side .who { margin-top:26px; font-size:12px; color:var(--ink-soft); line-height:1.5; }
  /* min-width:0, because a grid item defaults to min-width:auto and will grow
     to fit the widest table inside it, which defeats every .scroll box and
     drags the whole page sideways on a phone. */
  main { padding:26px 30px 60px; max-width:1260px; min-width:0; }
  h1 { font-size:24px; margin:0 0 4px; letter-spacing:-.01em; }
  h2 { font-size:17px; margin:28px 0 12px; }
  .sub { color:var(--ink-soft); font-size:14px; margin:0 0 22px; }
  .tiles { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:14px; }
  .tile { background:var(--card); border:1px solid var(--border); border-radius:var(--radius); padding:16px 18px; }
  .tile b { display:block; font-size:26px; letter-spacing:-.02em; }
  .tile span { font-size:12.5px; color:var(--ink-soft); }
  table { width:100%; border-collapse:collapse; font-size:14px; background:var(--card);
          border:1px solid var(--border); border-radius:var(--radius); overflow:hidden; }
  th { text-align:left; font-size:11.5px; text-transform:uppercase; letter-spacing:.05em;
       color:var(--ink-soft); background:var(--paper-soft); padding:10px 14px; }
  td { padding:11px 14px; border-top:1px solid var(--border); }
  tr.row:hover td { background:var(--paper-soft); cursor:pointer; }
  .pill { display:inline-block; font-size:11.5px; font-weight:700; padding:3px 9px; border-radius:999px;
          background:var(--blue-light); color:var(--blue); text-transform:capitalize; }
  .pill.new { background:#fde68a33; color:var(--warn); }
  .pill.paid, .pill.closed, .pill.delivered { background:#17a34a22; color:var(--ok); }
  .pill.lost { background:#dc262622; color:var(--bad); }
  .bar { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:14px; }
  input, select, textarea, button { font:inherit; }
  input[type=text], input[type=number], input[type=date], input:not([type]), select, textarea {
    padding:9px 11px; border:1px solid var(--border); border-radius:9px;
    background:var(--paper); color:var(--ink); }
  textarea { width:100%; min-height:70px; resize:vertical; }
  button { padding:9px 15px; border-radius:999px; border:1px solid var(--border);
           background:var(--card); color:var(--ink); font-weight:600; cursor:pointer; }
  button.primary { background:var(--blue); border-color:transparent; color:#fff; }
  button.ghost { background:transparent; }
  button:hover { filter:brightness(1.05); }
  /* minmax(0,...) so a wide table inside scrolls in its own box instead of
     stretching the column and the page with it. */
  .grid2 { display:grid; grid-template-columns:minmax(0,1.4fr) minmax(0,1fr); gap:22px; align-items:start; }
  .card { background:var(--card); border:1px solid var(--border); border-radius:var(--radius); padding:18px 20px; }
  .kv { display:grid; grid-template-columns:110px 1fr; gap:6px 12px; font-size:14px; }
  .kv dt { color:var(--ink-soft); }
  .kv dd { margin:0; }
  .timeline li { font-size:13.5px; color:var(--ink-soft); margin-bottom:8px; list-style:none; }
  .timeline { padding:0; margin:0; }
  .muted { color:var(--ink-soft); font-size:13px; }
  .lines td { padding:6px 8px; }
  .lines input[type=text], .lines input[type=number] { width:100%; }
  /* Fixed layout, so the Item column takes the room that is left rather than
     the number boxes taking it and Item shrinking to a sliver. */
  table.lines { table-layout:fixed; }
  .right { text-align:right; }
  .flash { padding:10px 14px; border-radius:10px; background:var(--blue-light); color:var(--blue);
           font-size:13.5px; margin-bottom:14px; }
  /* A table with six columns cannot be squeezed into a phone, so it is not
     asked to. Every table sits in its own scroller and the page itself never
     scrolls sideways, which is what makes a back office feel broken on a
     phone more than anything else. */
  .scroll { overflow-x:auto; -webkit-overflow-scrolling:touch; margin:0 0 4px; }
  .scroll table { min-width:520px; }
  @media (max-width:820px) {
    body { overflow-x:hidden; }
    /* auto 1fr, or the grid splits the screen and the top bar grows into a
       half-empty panel that pushes the actual work below the fold. */
    .layout { grid-template-columns:minmax(0,1fr); grid-template-rows:auto 1fr; }
    .side { position:sticky; top:0; z-index:20; padding:10px 12px 8px;
            border-right:none; border-bottom:1px solid var(--border);
            background:var(--paper-soft); }
    .brand { font-size:15px; margin:0 0 8px; }
    .nav { display:flex; gap:6px; overflow-x:auto; padding-bottom:2px; scrollbar-width:none; }
    .nav::-webkit-scrollbar { display:none; }
    .nav a { padding:7px 13px; font-size:13.5px; white-space:nowrap; }
    .side .who { margin-top:8px; font-size:11px; }
    .grid2 { grid-template-columns:minmax(0,1fr); }
    main { padding:16px 14px 60px; }
    h1 { font-size:20px; }
    .card { padding:14px 15px; }
    .kv { grid-template-columns:92px 1fr; }
    button { padding:10px 14px; }
    .tiles { grid-template-columns:1fr 1fr; gap:10px; }
    .tile { padding:12px 14px; }
    .tile b { font-size:22px; }
  }
  .lines thead th { text-align:left; font-size:12px; text-transform:uppercase; letter-spacing:.06em;
    color:var(--ink-soft); font-weight:600; padding:0 8px 6px; }
  .lines td { padding:4px 8px; vertical-align:middle; }
  .lines select.pick { width:100%; margin-bottom:5px; padding:6px 8px; border-radius:8px;
    border:1px solid var(--border); background:var(--paper); color:var(--ink-soft); font-size:13px; }
  .lines .lt { font-variant-numeric:tabular-nums; color:var(--ink); }
  .qsum { margin-top:12px; padding-top:12px; border-top:1px solid var(--border); max-width:340px; margin-left:auto; }
  .obline { display:flex; align-items:center; gap:8px; margin-top:12px; font-size:13px; flex-wrap:wrap; }
  .obline input { width:auto; margin:0; }
  .qrow { display:flex; justify-content:space-between; gap:20px; padding:3px 0; color:var(--ink-soft); font-size:14px; }
  .qrow b { color:var(--ink); font-variant-numeric:tabular-nums; }
  .qrow.total { border-top:1px solid var(--border); margin-top:6px; padding-top:8px; font-size:17px; color:var(--ink); }
  .qwarn { margin-top:10px; font-size:13px; line-height:1.5; color:var(--warn); }
  .flash.ok { background:#0f3a24; border-color:#1c6b41; color:#b8f0d0; }
  .steps { margin:12px 0 16px; padding-left:20px; line-height:1.9; }
  .steps code.copy { background:var(--card); padding:3px 8px; border-radius:6px; font-size:13px; }
  .steps code.copy.copied { outline:2px solid var(--blue); }
  button.small { padding:4px 10px; font-size:13px; }
  label.inline { display:flex; align-items:center; gap:10px; margin:14px 0 6px; font-size:13px; color:var(--ink-soft); }
  label.inline select { padding:8px 10px; border-radius:9px; border:1px solid var(--border);
    background:var(--paper); color:var(--ink); font-size:14px; }
  #view .card + .card { margin-top:16px; }
  /* to-do list */
  .todo-group { margin:18px 0 8px; font-size:13px; font-weight:800; letter-spacing:.06em; text-transform:uppercase; color:var(--ink-soft); display:flex; gap:8px; align-items:center; }
  .todo-group.late { color:var(--bad); } .todo-group.today { color:var(--blue); }
  .todo-group .n { background:var(--paper-soft); border:1px solid var(--border); color:var(--ink-soft); border-radius:999px; padding:1px 8px; font-size:11.5px; letter-spacing:0; }
  .todo { background:var(--card); border:1px solid var(--border); border-radius:var(--radius); padding:12px 14px; margin-bottom:8px; }
  .todo.late { border-left:4px solid var(--bad); } .todo.today { border-left:4px solid var(--blue); }
  .todo-top { display:flex; justify-content:space-between; gap:10px; align-items:flex-start; }
  .todo-what { font-weight:700; font-size:15.5px; text-decoration:none; }
  .todo-sub { color:var(--ink-soft); font-size:13px; margin-top:3px; }
  .todo-due { font-size:12.5px; font-weight:700; white-space:nowrap; color:var(--ink-soft); }
  .todo-due.late { color:var(--bad); } .todo-due.today { color:var(--blue); }
  .todo-actions { display:flex; gap:6px; flex-wrap:wrap; margin-top:10px; }
  .todo-actions button { padding:7px 12px; font-size:13px; border-radius:999px; }
  .todo-actions button.on { background:var(--ok); border-color:var(--ok); color:#fff; }
  .todo-tags { display:inline-flex; gap:6px; margin-left:6px; vertical-align:middle; }
  .tag { font-size:11px; font-weight:800; padding:2px 7px; border-radius:6px; background:var(--paper-soft); border:1px solid var(--border); color:var(--ink-soft); }
  .tag.half { color:var(--warn); border-color:#b8770b55; } .tag.full { color:var(--ok); border-color:#17a34a55; }
  .chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:6px; }
  .chips label { margin:0 !important; }
  .chips input { position:absolute; opacity:0; width:1px; height:1px; }
  .chips span { display:inline-block; padding:8px 13px; border-radius:999px; border:1px solid var(--border); background:var(--paper); color:var(--ink); font-size:13.5px; font-weight:600; cursor:pointer; }
  .chips input:checked + span { background:var(--blue); border-color:var(--blue); color:#fff; }
  .quick-dates { display:flex; gap:6px; flex-wrap:wrap; margin-top:6px; }
  /* ---- order lists (to-do and orders): one clean table style ---- */
  .kpis { display:grid; grid-template-columns:repeat(6,1fr); gap:10px; margin:4px 0 22px; }
  .kpi { background:var(--card); border:1px solid var(--border); border-radius:var(--radius); padding:12px 14px; text-decoration:none; color:inherit; display:block; }
  .kpi b { display:block; font-size:22px; line-height:1.15; font-variant-numeric:tabular-nums; }
  .kpi span { font-size:12px; color:var(--ink-soft); font-weight:600; }
  .kpi.bad b { color:var(--bad); } .kpi.blue b { color:var(--blue); } .kpi.ok b { color:var(--ok); } .kpi.warn b { color:var(--warn); }
  .ol { background:var(--card); border:1px solid var(--border); border-radius:var(--radius); overflow:hidden; margin-bottom:18px; }
  .ol-title { display:flex; align-items:center; gap:8px; padding:11px 16px; font-size:12.5px; font-weight:800; letter-spacing:.06em; text-transform:uppercase; color:var(--ink-soft); background:var(--paper-soft); border-bottom:1px solid var(--border); }
  .ol-title .n { font-weight:700; letter-spacing:0; background:var(--card); border:1px solid var(--border); border-radius:999px; padding:0 8px; font-size:11.5px; }
  .ol-title.late { color:var(--bad); } .ol-title.today { color:var(--blue); } .ol-title.quoted { color:#7c3aed; }
  .ol table { width:100%; border-collapse:collapse; table-layout:fixed; }
  .ol col.w-due { width:118px; } .ol col.w-cus { width:19%; } .ol col.w-amt { width:118px; } .ol col.w-pay { width:112px; }
  .ol col.w-st { width:142px; } .ol col.w-crt { width:92px; } .ol col.w-act { width:296px; }
  .ol .c-amt .py { font-size:11px; padding:1px 8px; }
  .ol .c-cus { overflow:hidden; text-overflow:ellipsis; }
  .ol th { text-align:left; font-size:11.5px; font-weight:700; color:var(--ink-soft); text-transform:uppercase; letter-spacing:.05em; padding:9px 12px; border-bottom:1px solid var(--border); white-space:nowrap; }
  .ol td { padding:12px; border-bottom:1px solid var(--border); vertical-align:middle; font-size:14px; }
  .ol tr:last-child td { border-bottom:0; }
  .ol tr.row { cursor:pointer; } .ol tr.row:hover td { background:var(--paper-soft); }
  .ol .c-due { width:110px; white-space:nowrap; font-weight:700; font-size:13px; }
  .ol .c-due.late { color:var(--bad); } .ol .c-due.today { color:var(--blue); } .ol .c-due.none { color:var(--ink-soft); font-weight:500; }
  .ol .c-ord b { display:block; font-size:14.5px; }
  .ol .c-ord small, .ol .c-cus small { display:block; color:var(--ink-soft); font-size:12.5px; margin-top:2px; max-width:420px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ol .ref { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12px; color:var(--ink-soft); }
  .ol .c-amt { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; font-weight:700; }
  .ol .c-amt small { display:block; font-weight:500; color:var(--warn); font-size:12px; }
  .ol th.r { text-align:right; }
  .ol .c-act { text-align:right; white-space:nowrap; }
  .ol .c-act button { padding:7px 12px; font-size:13px; border-radius:8px; }
  .ol .c-act button + button { margin-left:6px; }
  .ol .c-act select { padding:6px 8px; font-size:13px; border-radius:8px; margin-left:6px; width:auto; }
  .st, .py { display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:700; padding:3px 10px; border-radius:999px; white-space:nowrap; }
  .st::before, .py::before { content:""; width:7px; height:7px; border-radius:50%; background:currentColor; }
  .st.s-new { color:#b8770b; background:#b8770b1a; } .st.s-quoted { color:#7c3aed; background:#7c3aed1a; }
  .st.s-approved { color:#0e7490; background:#0e74901a; } .st.s-printing { color:var(--blue); background:var(--blue-light); }
  .st.s-ready { color:#0f766e; background:#0f766e1a; } .st.s-delivered, .st.s-paid, .st.s-closed { color:var(--ok); background:#17a34a1a; }
  .st.s-lost { color:var(--bad); background:#dc26261a; }
  .py.p-none { color:var(--ink-soft); background:var(--paper-soft); } .py.p-half { color:var(--warn); background:#b8770b1a; } .py.p-full { color:var(--ok); background:#17a34a1a; }
  .py.p-na { color:var(--ink-soft); background:none; padding-left:0; } .py.p-na::before { display:none; }
  .wa { color:#16a34a; font-size:11px; font-weight:800; margin-left:4px; }
  .seg { display:inline-flex; border:1px solid var(--border); border-radius:10px; overflow:hidden; }
  .seg a { padding:8px 14px; font-size:13.5px; font-weight:700; text-decoration:none; color:var(--ink-soft); border-right:1px solid var(--border); }
  .seg a:last-child { border-right:0; } .seg a.on { background:var(--blue); color:#fff; }
  .seg a .n { font-weight:600; opacity:.75; margin-left:4px; }
  .olbar { display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:16px; }
  .olbar input { max-width:300px; padding:9px 12px; border:1px solid var(--border); border-radius:10px; background:var(--card); color:var(--ink); font:inherit; font-size:14px; }
  @media (max-width:900px) {
    .kpis { grid-template-columns:repeat(2,1fr); }
    .ol thead { display:none; }
    .ol table, .ol tbody, .ol tr, .ol td { display:block; width:auto; }
    .ol colgroup { display:none; }
    .ol tr { padding:12px 14px; border-bottom:1px solid var(--border); display:grid; grid-template-columns:1fr auto; gap:4px 12px; }
    .ol tr:last-child { border-bottom:0; }
    .ol td { padding:0; border:0; }
    .ol .c-ord { grid-column:1; grid-row:1; } .ol .c-amt { grid-column:2; grid-row:1; }
    .ol .c-cus { grid-column:1; } .ol .c-due { grid-column:2; width:auto; text-align:right; }
    .ol .c-st { grid-column:1; } .ol .c-pay { grid-column:2; text-align:right; }
    .ol .c-act { grid-column:1 / -1; text-align:left; margin-top:6px; }
    .ol .c-crt { display:none; }
    .ol .c-ord small, .ol .c-cus small { max-width:none; white-space:normal; }
  }
  /* money */
  .yearbar { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:16px; }
  .yearbar a { padding:7px 14px; border-radius:999px; border:1px solid var(--border); text-decoration:none; color:var(--ink); font-weight:700; font-size:14px; }
  .yearbar a.on { background:var(--blue); border-color:var(--blue); color:#fff; }
  .tile.big b { color:var(--ok); }
  .mchart { width:100%; height:auto; display:block; }
  .mchart .bar { fill:var(--blue); } .mchart .ghost { fill:var(--blue-light); }
  .mchart text { fill:var(--ink-soft); font-size:11px; font-family:inherit; }
  .mrow { display:flex; justify-content:space-between; gap:10px; padding:8px 0; border-bottom:1px solid var(--border); font-size:14px; }
  .mrow:last-child { border-bottom:0; }
  .mrow .bar-bg { flex:1; margin:0 10px; align-self:center; height:6px; border-radius:3px; background:var(--paper-soft); overflow:hidden; }
  .mrow .bar-bg i { display:block; height:100%; background:var(--blue); border-radius:3px; }
  .mgrid { display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-top:16px; }
  @media (max-width:760px) { .mgrid { grid-template-columns:1fr; } }
  .dropzone { border:2px dashed var(--border); border-radius:var(--radius); padding:26px 16px; text-align:center; cursor:pointer;
    display:flex; flex-direction:column; align-items:center; gap:4px; background:var(--paper-soft); transition:border-color .15s, background .15s; }
  .dropzone:hover, .dropzone.over { border-color:var(--blue); background:var(--blue-light); }
  .dz-icon { font-size:28px; color:var(--blue); line-height:1; }
  .dz-list { margin-top:8px; }
  .dz-file { display:flex; justify-content:space-between; align-items:center; gap:10px; padding:8px 12px; margin-top:6px;
    border-radius:10px; background:var(--blue-light); font-size:13.5px; font-weight:600; word-break:break-all; }
  .dz-file .muted { white-space:nowrap; font-weight:500; }
  /* The website switch. A real checkbox underneath, so it keeps keyboard
     focus and a screen reader still hears "checkbox, checked". */
  .switch { position:relative; display:inline-block; width:42px; height:24px; cursor:pointer; }
  .switch input { position:absolute; opacity:0; width:100%; height:100%; margin:0; cursor:pointer; }
  .switch span { position:absolute; inset:0; border-radius:999px; background:var(--border); transition:background .15s; pointer-events:none; }
  .switch span::after { content:""; position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%;
    background:#fff; box-shadow:0 1px 2px rgba(0,0,0,.25); transition:transform .15s; }
  .switch input:checked + span { background:var(--ok); }
  .switch input:checked + span::after { transform:translateX(18px); }
  .switch input:focus-visible + span { outline:2px solid var(--blue); outline-offset:2px; }
  /* On a phone the price list stops being a table: each item is a small card
     with the name and description on top and price, website switch, quotes and
     remove on one line, so the switch is always under a thumb and never off
     the right edge of the screen. */
  @media (max-width:820px) {
    .scroll table.pl { min-width:0; }
    table.pl, table.pl tbody, table.pl tr, table.pl td { display:block; width:100%; }
    table.pl tr:first-child { display:none; }
    table.pl tr[hidden] { display:none; }
    table.pl tr[data-id] { display:grid; grid-template-columns:minmax(0,1fr) auto auto auto; gap:8px 12px;
      align-items:center; padding:12px 14px; border-top:1px solid var(--border); }
    table.pl tr[data-id]:nth-child(2) { border-top:none; }
    table.pl td { padding:0; border:none; width:auto; }
    table.pl td:nth-child(1), table.pl td:nth-child(2) { grid-column:1 / -1; }
    table.pl td input[type=text], table.pl td input[type=number] { width:100%; }
    table.pl td[data-l] { display:flex; flex-direction:column; align-items:center; gap:3px; }
    table.pl td[data-l]::before { content:attr(data-l); font-size:10.5px; text-transform:uppercase;
      letter-spacing:.05em; color:var(--ink-soft); }
  }
  .co { font-size:13px; font-weight:600; color:var(--ink); }
  .orders-head { align-items:center; margin:26px 0 10px; }
  .orders-head h2 { margin:0; }
  /* One colour per side of the business, the same on the list and on the
     order itself, so a glance says which kind of job it is. */
  .dot { display:inline-block; width:10px; height:10px; border-radius:50%; margin-right:8px; vertical-align:1px; }
  .dot.print { background:var(--blue); }
  .dot.dev { background:#8b5cf6; }
  .side-print table { border-top:3px solid var(--blue); }
  .side-dev table { border-top:3px solid #8b5cf6; }
  .head + .grid2 { margin-top:16px; }
  /* On a phone a quote line is a small block: what it is across the top,
     then quantity, price, line total and remove on one row beneath. Four
     fixed columns do not fit in 360 pixels and the item name lost. */
  @media (max-width:820px) {
    table.lines, table.lines tbody, table.lines tr, table.lines td { display:block; width:100%; }
    table.lines thead { display:none; }
    table.lines tr { display:grid; grid-template-columns:70px minmax(0,1fr) auto auto; gap:6px 8px;
      align-items:center; padding:8px 0; border-bottom:1px solid var(--border); }
    table.lines td { padding:0; width:auto; }
    table.lines td:first-child { grid-column:1 / -1; }
  }
  .savebar { position:sticky; bottom:0; margin-top:14px; padding:12px 0; background:var(--paper); }
  .form label { display:block; margin:10px 0; font-size:13px; color:var(--ink-soft); }
  .form label.check { display:flex; align-items:center; gap:8px; margin-top:14px; }
  .form label.check input { display:inline-block; width:auto; margin:0; }
  .form input { display:block; width:100%; max-width:520px; margin-top:4px; padding:9px 11px;
    border-radius:9px; border:1px solid var(--border); background:var(--paper); color:var(--ink); font-size:14px; }
  .danger { color:var(--bad); border-color:var(--bad); background:transparent; }
  .head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; }
  .linkish { color:var(--blue); text-decoration:none; font-weight:600; }
  .linkish:hover { text-decoration:underline; }
  .empty { border:1px dashed var(--border); border-radius:var(--radius); padding:28px 20px;
    text-align:center; color:var(--ink-soft); font-size:14px; }
  .empty b { display:block; color:var(--ink); font-size:15px; margin-bottom:4px; }
  .stack { display:grid; gap:8px; }
  .picked { font-size:13px; color:var(--ink-soft); margin-top:6px; }
  .hit { display:flex; justify-content:space-between; gap:10px; align-items:center;
    padding:7px 10px; border:1px solid var(--border); border-radius:9px; font-size:13px; }
  dialog { border:1px solid var(--border); border-radius:var(--radius); background:var(--card);
    color:var(--ink); padding:20px; width:min(440px,92vw); }
  dialog::backdrop { background:rgba(0,0,0,.5); }

  .wabtn { display:inline-flex; align-items:center; gap:6px; vertical-align:middle; margin-left:6px; padding:7px 9px; border-radius:8px; background:#16a34a1a; color:#16a34a; font-size:13px; font-weight:700; text-decoration:none; }
  .wabtn:hover { background:#16a34a; color:#fff; }
  .ol .c-st small.wait { display:block; margin-top:3px; font-size:11.5px; color:var(--ink-soft); } .ol .c-st small.wait.cold { color:var(--bad); font-weight:700; }
  .qnote { display:flex; gap:12px; justify-content:space-between; align-items:center; flex-wrap:wrap; margin:0 0 12px; padding:10px 14px; border-radius:10px; background:#7c3aed12; font-size:13.5px; color:var(--ink-soft); }
  .board { display:grid; grid-template-columns:repeat(5,minmax(200px,1fr)); gap:12px; align-items:start; overflow-x:auto; padding-bottom:8px; }
  .bcol { background:var(--paper-soft); border:1px solid var(--border); border-radius:var(--radius); padding:10px; min-height:140px; transition:background .15s, border-color .15s; }
  .bcol.over { border-color:var(--blue); background:var(--blue-light); }
  .bcol-h { display:flex; align-items:center; gap:8px; margin:2px 2px 10px; font-size:12.5px; }
  .bcol-h .n { font-weight:800; color:var(--ink-soft); } .bcol-h .tot { margin-left:auto; color:var(--ink-soft); font-weight:600; }
  .bcard { background:var(--card); border:1px solid var(--border); border-radius:11px; padding:11px 12px; margin-bottom:8px; cursor:grab; box-shadow:0 1px 2px #0000000d; }
  .bcard:hover { border-color:var(--blue); } .bcard:active { cursor:grabbing; }
  .bc-top { display:flex; justify-content:space-between; gap:8px; font-size:14px; } .bc-top b { overflow:hidden; text-overflow:ellipsis; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
  .bc-amt { font-weight:700; white-space:nowrap; font-size:13px; }
  .bc-cus { font-size:12.5px; color:var(--ink-soft); margin-top:3px; } .bc-cus .ref { opacity:.7; margin-left:4px; }
  .bc-meta { display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-top:7px; font-size:12px; }
  .bc-due { font-weight:700; color:var(--ink-soft); } .bc-due.late { color:var(--bad); } .bc-due.today { color:var(--blue); }
  .bc-act { display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-top:9px; } .bc-act button { padding:6px 10px; font-size:12.5px; border-radius:8px; } .bc-act .wabtn { margin-left:auto; }
  .bempty { text-align:center; color:var(--ink-soft); font-size:12.5px; padding:22px 0; border:1px dashed var(--border); border-radius:10px; }
  .ins { display:grid; grid-template-columns:1.5fr repeat(4,1fr); gap:12px; margin:0 0 18px; }
  .in { position:relative; background:var(--card); border:1px solid var(--border); border-radius:var(--radius); padding:14px 16px; text-decoration:none; color:inherit; display:block; }
  .in.link:hover { border-color:var(--blue); }
  .in span { display:block; font-size:12px; color:var(--ink-soft); font-weight:600; } .in b { display:block; font-size:24px; letter-spacing:-.02em; margin:4px 0 2px; }
  .in.big b { font-size:28px; } .in em { font-style:normal; font-size:12px; color:var(--ink-soft); } .in em.up { color:var(--ok); } .in em.down { color:var(--bad); }
  .spark { position:absolute; right:14px; bottom:14px; width:78px; height:34px; } .spark rect { fill:var(--border); } .spark rect.now { fill:var(--blue); }
  .findbtn { display:flex; align-items:center; gap:8px; width:100%; margin:0 0 14px; padding:9px 12px; border:1px solid var(--border); border-radius:10px; background:var(--card); color:var(--ink-soft); font:inherit; font-size:13.5px; font-weight:600; cursor:pointer; }
  .findbtn kbd { margin-left:auto; font:inherit; font-size:11px; border:1px solid var(--border); border-radius:5px; padding:1px 6px; }
  #find { position:fixed; inset:0; z-index:100; background:#0009; display:flex; justify-content:center; align-items:flex-start; padding:9vh 14px 0; }
  #find[hidden] { display:none; }
  .findbox { width:100%; max-width:560px; background:var(--card); border:1px solid var(--border); border-radius:16px; overflow:hidden; box-shadow:0 24px 60px #0006; }
  .findbox input { width:100%; border:0; border-bottom:1px solid var(--border); border-radius:0; padding:16px 18px; font:inherit; font-size:16px; background:transparent; color:var(--ink); outline:none; }
  #find-list { max-height:56vh; overflow-y:auto; padding:6px; }
  .fi { display:grid; grid-template-columns:78px 1fr; gap:0 10px; padding:9px 12px; border-radius:10px; cursor:pointer; }
  .fi.on, .fi:hover { background:var(--blue-light); }
  .fi .fk { grid-row:1 / 3; align-self:center; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.04em; color:var(--ink-soft); }
  .fi b { font-size:14px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } .fi small { font-size:12px; color:var(--ink-soft); }
  @media (max-width:900px) {
    .board { grid-template-columns:repeat(5,82vw); scroll-snap-type:x mandatory; } .bcol { scroll-snap-align:start; }
    .ins { grid-template-columns:1fr 1fr; } .in.big { grid-column:1 / -1; }
    .findbtn { position:absolute; top:8px; right:12px; width:auto; margin:0; padding:6px 10px; } .findbtn kbd, .findbtn span { display:none; }
    .ol .c-act .wabtn { margin-left:6px; }
  }
  /* ---- Futuristic dark theme, A3D blue. Always dark. ---- */
  :root {
    --blue:#3d7bff; --blue-dark:#8fb4ff; --blue-light:#3d7bff24;
    --ink:#f3f7ea; --ink-soft:#8d9684; --paper:#07090a; --paper-soft:#0c0f10;
    --card:#101415; --border:#20272a; --ok:#3dffa0; --warn:#ffc53d; --bad:#ff4d6a;
    --radius:16px; color-scheme:dark;
  }
  body { background:
      radial-gradient(900px 500px at 85% -10%, #3d7bff14, transparent 60%),
      radial-gradient(700px 500px at 0% 100%, #2ee6ff12, transparent 60%),
      linear-gradient(#ffffff05 1px, transparent 1px) 0 0 / 100% 44px,
      linear-gradient(90deg, #ffffff05 1px, transparent 1px) 0 0 / 44px 100%,
      var(--paper); background-attachment:fixed; }
  .side { background:#0a0d0ecc; backdrop-filter:blur(14px); }
  .brand { text-transform:uppercase; letter-spacing:.14em; font-size:14px; }
  .brand span { color:var(--blue); text-shadow:0 0 18px #3d7bff88; }
  h1 { font-size:28px; letter-spacing:-.03em; }
  h1::before { content:""; display:inline-block; width:8px; height:8px; margin-right:12px; border-radius:2px; background:var(--blue); box-shadow:0 0 14px var(--blue); vertical-align:middle; transform:rotate(45deg); }
  .nav a { border-radius:10px; letter-spacing:.01em; border:1px solid transparent; }
  .nav a:hover { background:#ffffff08; }
  .nav a.on, .seg a.on { background:var(--blue); color:#fff; box-shadow:0 0 22px #3d7bff44; }
  button { border-radius:10px; background:#ffffff06; color:var(--ink); }
  button.primary { background:var(--blue); color:#fff; font-weight:800; box-shadow:0 0 0 1px #3d7bff, 0 6px 26px #3d7bff3d; }
  .card, .kpi, .in, .ol, .bcol, .tile, .findbtn { background:linear-gradient(180deg, #ffffff09, #ffffff03); border-color:#ffffff14; backdrop-filter:blur(10px); }
  .bcard { background:#12181a; border-color:#ffffff14; box-shadow:none; } .bcard:hover { border-color:var(--blue); box-shadow:0 0 0 1px #3d7bff55, 0 8px 30px #3d7bff1f; }
  .ol-title { background:#ffffff05; letter-spacing:.14em; font-size:11.5px; }
  .ol th, .in span, .kpi span { letter-spacing:.1em; text-transform:uppercase; font-size:10.5px; }
  .ol tr.row:hover td { background:#3d7bff0a; }
  .kpi b, .in b, .c-amt, .bc-amt, .tile b { font-family:ui-monospace,"SF Mono","JetBrains Mono",Menlo,"DejaVu Sans Mono",monospace; letter-spacing:-.03em; }
  .in.big { border-color:#3d7bff55; box-shadow:inset 0 0 40px #3d7bff0d; } .in.big b { color:var(--blue); text-shadow:0 0 24px #3d7bff55; }
  .spark rect { fill:#ffffff1c; } .spark rect.now { fill:var(--blue); filter:drop-shadow(0 0 5px #3d7bff); }
  .st, .py { border-radius:6px; border:1px solid currentColor; background:transparent !important; text-transform:uppercase; font-size:10.5px; letter-spacing:.06em; }
  .st.s-printing { color:var(--blue); } .st.s-approved { color:#2ee6ff; } .st.s-quoted { color:#b78bff; } .st.s-new { color:var(--warn); } .st.s-ready { color:var(--ok); }
  .ol select, .olbar input { background:#ffffff08; border-color:#ffffff1a; color:var(--ink); }
  .wabtn { background:#3dffa01a; color:#3dffa0; }
  .linkish { color:var(--blue); }
  .qnote { background:#b78bff14; }

  .track { display:flex; gap:0; margin:6px 0 16px; }
  .tstep { flex:1; display:flex; flex-direction:column; align-items:center; gap:7px; padding:0; border:0; background:none !important; box-shadow:none; border-radius:0; color:var(--ink-soft); font-size:12.5px; font-weight:600; position:relative; cursor:pointer; }
  .tstep::before { content:""; position:absolute; top:15px; left:-50%; width:100%; height:2px; background:var(--border); }
  .tstep:first-child::before { display:none; }
  .tstep i { position:relative; z-index:1; font-style:normal; width:32px; height:32px; border-radius:50%; display:grid; place-items:center; background:var(--card); border:2px solid var(--border); font-size:13px; font-weight:800; }
  .tstep.past::before, .tstep.now::before { background:var(--blue); }
  .tstep.past i { background:var(--blue); border-color:var(--blue); color:#fff; }
  .tstep.now { color:var(--ink); } .tstep.now i { border-color:var(--blue); color:var(--blue); box-shadow:0 0 0 4px var(--blue-light), 0 0 18px var(--blue); }
  .tnext { align-items:center; } .tnext .big { padding:12px 20px; font-size:15px; } .tnext .tlost { margin-left:auto; color:var(--ink-soft); }
  .tdone { color:var(--ok); font-weight:700; }

  /* ---- The order page: one hero that says where the order is, left to right ---- */
  .ohero { position:relative; overflow:hidden; border:1px solid #3d7bff3d; border-radius:22px; padding:24px 26px 22px;
    background:radial-gradient(700px 260px at 0% 0%, #3d7bff26, transparent 65%), radial-gradient(600px 300px at 100% 120%, #2ee6ff14, transparent 60%), var(--card);
    box-shadow:0 0 0 1px #ffffff05 inset, 0 24px 60px -30px #3d7bff66; }
  .ohero + .grid2 { margin-top:18px; } .ohero h1::before { display:none; }
  .ohead { display:flex; justify-content:space-between; align-items:flex-start; gap:14px; flex-wrap:wrap; }
  .oref { margin:0 0 6px; font-size:12.5px; letter-spacing:.08em; text-transform:uppercase; color:var(--ink-soft); font-weight:700; }
  .oref b { color:var(--blue); font-family:ui-monospace,Menlo,monospace; letter-spacing:.02em; } .oref .wa { color:#3dffa0; }
  .ohero h1 { font-size:38px; line-height:1.05; margin:0; letter-spacing:-.035em; } .ohero h1 small { font-size:.6em; color:var(--blue); font-weight:800; margin-right:4px; }
  .owho { margin:8px 0 0; font-size:15.5px; color:var(--ink-soft); } .owho a { color:var(--ink); font-weight:700; text-decoration:none; } .owho a:hover { color:var(--blue); }
  .oacts { display:flex; gap:8px; align-items:center; flex-wrap:wrap; } .oacts .wabtn { margin-left:0; padding:10px 14px; border-radius:999px; font-weight:700; }
  .omore { position:relative; } .omore summary { list-style:none; cursor:pointer; padding:9px 14px; border-radius:999px; border:1px solid var(--border); font-weight:600; font-size:14px; }
  .omore summary::-webkit-details-marker { display:none; }
  .omore > div { position:absolute; right:0; top:calc(100% + 6px); z-index:5; display:flex; flex-direction:column; gap:6px; padding:8px; min-width:210px; border-radius:14px; background:var(--paper-soft); border:1px solid var(--border); box-shadow:0 18px 40px -12px #000; }
  .omore > div button { border-radius:10px; text-align:left; }

  .flow { display:flex; margin:26px 0 6px; }
  .fstep { flex:1; position:relative; display:flex; flex-direction:column; align-items:center; gap:9px; padding:0; border:0; background:none !important; box-shadow:none; border-radius:0; color:var(--ink-soft); font-size:13.5px; font-weight:700; cursor:pointer; }
  .fstep::before { content:""; position:absolute; top:21px; left:-50%; width:100%; height:4px; border-radius:4px; background:#ffffff12; }
  .fstep:first-child::before { display:none; }
  .fstep i { position:relative; z-index:1; font-style:normal; width:46px; height:46px; border-radius:50%; display:grid; place-items:center; background:var(--paper-soft); border:2px solid #ffffff1c; font-size:16px; font-weight:800; transition:transform .15s; }
  .fstep:hover i { transform:scale(1.08); }
  .fstep small { font-size:11px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:var(--blue); min-height:14px; }
  .fstep.past::before, .fstep.now::before { background:linear-gradient(90deg, #3d7bff, #2ee6ff); box-shadow:0 0 14px #3d7bff; }
  .fstep.past { color:var(--ink); } .fstep.past i { background:linear-gradient(135deg, #3d7bff, #2ee6ff); border-color:transparent; color:#04121f; }
  .fstep.now { color:#fff; } .fstep.now i { border-color:#2ee6ff; color:#2ee6ff; background:#0a1a2c; animation:fpulse 2s ease-out infinite; }
  .fstep.alldone i { background:linear-gradient(135deg, #3dffa0, #2ee6ff); }
  @keyframes fpulse { 0% { box-shadow:0 0 0 0 #2ee6ff88, 0 0 22px #3d7bff; } 70% { box-shadow:0 0 0 14px #2ee6ff00, 0 0 22px #3d7bff; } 100% { box-shadow:0 0 0 0 #2ee6ff00, 0 0 22px #3d7bff; } }
  @media (prefers-reduced-motion:reduce) { .fstep.now i, .gantt u.run { animation:none; } }
  .ohero .tnext { margin:14px 0 0; } .ohero .tnext .big { padding:13px 24px; font-size:16px; box-shadow:0 8px 30px -8px #3d7bff; }
  .fhint { font-size:12.5px; color:var(--ink-soft); margin:10px 0 0; }

  .otiles { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:12px; margin-top:22px; }
  .otile { text-align:left; padding:14px 16px; border-radius:16px; border:1px solid #ffffff12; background:#ffffff07; cursor:pointer; color:var(--ink); font-weight:400; }
  .otile:hover { border-color:#3d7bff66; }
  .otile span { display:block; font-size:11px; letter-spacing:.1em; text-transform:uppercase; color:var(--ink-soft); font-weight:700; }
  .otile b { display:block; font-size:22px; letter-spacing:-.02em; margin:6px 0 2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .otile em { font-style:normal; font-size:12.5px; color:var(--ink-soft); display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .otile.late b, .otile.bad b { color:var(--bad); } .otile.late { border-color:#ff4d6a55; background:#ff4d6a0f; }
  .otile.today b, .otile.tight b, .otile.warn b { color:var(--warn); } .otile.ok b { color:var(--ok); } .otile.none b { color:var(--ink-soft); }
  details.qfold > summary { cursor:pointer; font-size:17px; font-weight:700; list-style:none; display:flex; justify-content:space-between; align-items:center; }
  details.qfold > summary::-webkit-details-marker { display:none; }
  details.qfold > summary::after { content:"+"; font-size:22px; color:var(--blue); } details.qfold[open] > summary::after { content:"\2212"; }
  details.qfold[open] > summary { margin-bottom:12px; }

  /* ---- The plan as a picture: one lane per printer, time runs left to right ---- */
  .gantt { margin:12px 0 4px; }
  .grow { display:grid; grid-template-columns:74px minmax(0, 1fr) 82px; gap:10px; align-items:center; margin-bottom:8px; font-size:13.5px; }
  .grow > b { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } .grow > span { text-align:right; color:var(--ink-soft); font-size:12.5px; white-space:nowrap; }
  .grow > b small { display:block; font-weight:500; font-size:11px; color:var(--ink-soft); }
  .gbar { position:relative; height:34px; border-radius:9px; background:#ffffff08; overflow:hidden; }
  .gaxis { height:16px; background:none; overflow:visible; } .gaxis i { position:absolute; top:0; font-style:normal; font-size:10.5px; color:var(--ink-soft); transform:translateX(-50%); white-space:nowrap; font-family:ui-monospace,Menlo,monospace; }
  .gaxis i:first-child { transform:none; }
  .gantt s { position:absolute; top:0; bottom:0; background:repeating-linear-gradient(135deg, #ffffff09 0 6px, transparent 6px 12px); text-decoration:none; }
  .gantt u { position:absolute; top:4px; bottom:4px; border-radius:6px; text-decoration:none; background:linear-gradient(135deg, #3d7bff, #2ee6ff); color:#04121f; font-size:11.5px; font-weight:800; display:grid; place-items:center; overflow:hidden; min-width:3px; box-shadow:0 0 12px #3d7bff66; }
  .gantt u.done { background:#3dffa0aa; box-shadow:none; }
  .gantt u.run { background:linear-gradient(90deg, #3d7bff, #2ee6ff, #3d7bff); background-size:200% 100%; animation:gflow 2.2s linear infinite; }
  @keyframes gflow { to { background-position:-200% 0; } }
  .gantt .gnow { position:absolute; top:0; bottom:0; width:2px; background:#fff; box-shadow:0 0 8px #fff; z-index:2; }
  .glegend { font-size:12px; color:var(--ink-soft); margin:0 0 6px; display:flex; gap:14px; flex-wrap:wrap; }
  .glegend i { display:inline-block; width:14px; height:10px; border-radius:3px; vertical-align:-1px; margin-right:5px; background:linear-gradient(135deg, #3d7bff, #2ee6ff); }
  .glegend i.n { background:repeating-linear-gradient(135deg, #ffffff22 0 3px, transparent 3px 6px); border:1px solid #ffffff1c; }
  @media (max-width:900px) {
    .ohero { padding:18px 16px 16px; border-radius:18px; } .ohero h1 { font-size:27px; }
    .flow { margin-top:20px; } .fstep { font-size:10.5px; gap:6px; } .fstep i { width:36px; height:36px; font-size:13px; } .fstep::before { top:16px; height:3px; } .fstep small { font-size:9px; }
    .otiles { grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px; } .otile b { font-size:19px; }
    .ohero .tnext .big { flex:1 1 100%; }
    .grow { grid-template-columns:58px minmax(0, 1fr) 68px; gap:8px; font-size:12.5px; } .gbar { height:30px; } .grow > b small { display:none; }
  }
  .pform { display:grid; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, 1fr); gap:10px 12px; margin-bottom:12px; }
  .pform label { display:block; font-size:12px; color:var(--ink-soft); margin-bottom:4px; }
  .pform input { width:100%; min-width:0; }
  .pform { align-items:end; }
  .pform .ptime { display:flex; gap:5px; align-items:center; } .pform .ptime input { flex:1; padding-left:8px; padding-right:4px; } .pform .ptime span { color:var(--ink-soft); font-size:12px; }
  .pchips { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px; }
  .pchips button { padding:6px 12px; font-size:13px; } .pchips button small { opacity:.7; font-weight:400; }
  .pdone { margin:14px 0 4px; padding:14px 16px; border-radius:12px; background:#3d7bff12; border:1px solid #3d7bff44; }
  .pdone b { font-size:26px; display:block; } .pdone .pwhen { display:block; font-size:14px; margin:2px 0 6px; } .pdone.late { background:#ff4d6a14; border-color:#ff4d6a66; } .pdone.late em { color:var(--bad); }
  .pdone.tight em { color:var(--warn); } .pdone.ok em { color:var(--ok); } .pdone em { font-style:normal; font-weight:700; font-size:13px; }
  .psteps { list-style:none; margin:10px 0; padding:0; font-size:14px; }
  .psteps li { display:flex; gap:12px; padding:7px 0; border-bottom:1px solid var(--border); } .psteps li:last-child { border-bottom:0; }
  .psteps time { flex:0 0 132px; white-space:nowrap; font-family:ui-monospace,Menlo,monospace; color:var(--blue); font-size:13px; }
  .pstock { font-size:13px; margin:8px 0 0; } .pstock.short { color:var(--bad); } .pstock.fine { color:var(--ok); }
  @media (max-width:900px) { .pform { grid-template-columns:repeat(2, minmax(0, 1fr)); } .psteps time { flex-basis:118px; font-size:12px; } }
  .lostbox { display:flex; gap:12px; align-items:center; justify-content:space-between; flex-wrap:wrap; padding:12px 14px; border-radius:10px; background:#ff4d6a14; margin-bottom:14px; }
  @media (max-width:900px) { .tstep { font-size:10.5px; } .tstep i { width:28px; height:28px; } .tstep::before { top:13px; } .tnext .tlost { margin-left:0; } }
  .books { margin:0 0 14px; padding:9px 12px; border-radius:10px; font-size:13px; color:var(--ink-soft); background:#ffffff08; display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .books.ok { color:var(--ok); background:#3dffa010; } .books.warn { color:var(--warn); background:#ffc53d12; }
  .books button { padding:5px 10px; font-size:12.5px; }

  /* ================= Fresh look: wide, colour per stage, branches ================= */
  .s-new { --c:#ffc53d; --n:#2ee6ff; } .s-approved { --c:#2ee6ff; --n:#3d7bff; } .s-printing { --c:#3d7bff; --n:#3dffa0; }
  .s-ready { --c:#3dffa0; --n:#b78bff; } .s-delivered { --c:#b78bff; --n:#b78bff; } .s-quoted { --c:#b78bff; } .s-paid, .s-closed { --c:#3dffa0; } .s-lost { --c:#ff4d6a; }

  .layout { grid-template-columns:248px 1fr; }
  main { max-width:1680px; padding:30px 38px 70px; } main.r-board { max-width:none; }
  .head { margin-bottom:6px; } h1 { font-size:34px; } .sub { font-size:15px; margin-bottom:24px; max-width:900px; }
  h2 { letter-spacing:-.01em; }
  ::-webkit-scrollbar { width:10px; height:10px; } ::-webkit-scrollbar-thumb { background:#ffffff1a; border-radius:10px; border:2px solid transparent; background-clip:padding-box; } ::-webkit-scrollbar-thumb:hover { background:#3d7bff88; background-clip:padding-box; }

  /* sidebar */
  .side { padding:26px 16px; border-right:1px solid #ffffff10; background:linear-gradient(180deg, #0b1013ee, #07090aee); }
  .brand { font-size:15px; margin-bottom:20px; padding:0 8px; }
  .nav a { display:flex; align-items:center; gap:12px; padding:11px 12px; margin-bottom:2px; border-radius:12px; position:relative; }
  .nav a svg { flex:0 0 18px; opacity:.75; } .nav a:hover svg, .nav a.on svg { opacity:1; }
  .nav a.on, .seg a.on { background:linear-gradient(90deg, #3d7bff, #2a5fe0); box-shadow:0 8px 26px -8px #3d7bff, 0 0 0 1px #6fa0ff55 inset; }
  .nav a.on::before { content:""; position:absolute; left:-16px; top:9px; bottom:9px; width:4px; border-radius:0 4px 4px 0; background:#2ee6ff; box-shadow:0 0 14px #2ee6ff; }
  .navg { display:block; font-style:normal; font-size:10.5px; font-weight:800; letter-spacing:.16em; text-transform:uppercase; color:#5d6866; margin:18px 12px 8px; }
  .navg:first-child { margin-top:4px; }
  .findbtn { border-radius:12px; }

  /* cards, tiles, pills */
  .card, .ol { border-radius:18px; } .card { padding:22px 24px; }
  .ins { gap:16px; margin-bottom:22px; } .kpis { gap:14px; margin-bottom:26px; }
  .in, .kpi, .tile { border-radius:18px; padding:18px 20px; position:relative; overflow:hidden; transition:transform .15s, border-color .15s; }
  .in::after, .kpi::after, .tile::after { content:""; position:absolute; left:20px; right:20px; top:0; height:2px; border-radius:2px; background:linear-gradient(90deg, #3d7bff, #2ee6ff00); opacity:.7; }
  .kpi.bad::after { background:linear-gradient(90deg, #ff4d6a, #ff4d6a00); } .kpi.ok::after { background:linear-gradient(90deg, #3dffa0, #3dffa000); } .kpi.warn::after { background:linear-gradient(90deg, #ffc53d, #ffc53d00); }
  a.in:hover, a.kpi:hover { transform:translateY(-2px); border-color:#3d7bff66; }
  .in b { font-size:30px; } .in.big b { font-size:36px; } .kpi b { font-size:30px; } .tile b { font-size:30px; }
  .st, .py { padding:4px 10px; border-radius:999px; font-weight:800; }
  .st { color:var(--c, var(--ink-soft)); background:color-mix(in srgb, var(--c, #fff) 12%, transparent) !important; border-color:color-mix(in srgb, var(--c, #fff) 45%, transparent); }

  /* lists: each row wears its stage colour on the left edge */
  .ol { margin-bottom:22px; border-color:#ffffff12; }
  .ol-title { padding:14px 20px; font-size:12px; }
  @media (min-width:901px) {
    .ol th { padding:11px 14px; } .ol td { padding:16px 14px; font-size:14.5px; border-bottom-color:#ffffff0d; }
    .ol th:first-child, .ol td:first-child { padding-left:22px; }
    .ol tr.row td:first-child { box-shadow:inset 3px 0 0 var(--c, transparent); }
  }
  .ol tr.row:hover td { background:color-mix(in srgb, var(--c, #3d7bff) 7%, transparent); }
  .ol .c-ord b { font-size:15.5px; } .ol .c-act button { border-radius:999px; padding:8px 14px; }
  .seg { border-radius:999px; padding:3px; gap:2px; border-color:#ffffff14; background:#ffffff05; } .seg a { border-right:0; border-radius:999px; padding:8px 16px; white-space:nowrap; } .seg { max-width:100%; overflow-x:auto; scrollbar-width:none; } .seg::-webkit-scrollbar { display:none; }
  .olbar { margin-bottom:22px; }
  .ol col.w-amt { width:158px; } .ol col.w-st { width:150px; } .ol .st, .ol .py { padding:3px 9px; }

  /* ---- the flow line: a node per stage, a moving rail to the next ---- */
  .lhead { position:relative; display:flex; align-items:center; height:60px; }
  .lnode { position:relative; z-index:1; flex:0 0 60px; width:60px; height:60px; border-radius:50%; display:grid; place-items:center; font:800 22px ui-monospace,Menlo,monospace; color:var(--c);
    background:radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--c) 30%, #0a0f12), #0a0f12 70%); border:2px solid var(--c);
    box-shadow:0 0 0 7px color-mix(in srgb, var(--c) 10%, transparent), 0 0 34px color-mix(in srgb, var(--c) 60%, transparent); }
  .lane.idle .lnode { box-shadow:none; background:#0a0f12; border-color:color-mix(in srgb, var(--c) 45%, transparent); color:color-mix(in srgb, var(--c) 55%, transparent); }
  .lhead::after { content:""; position:absolute; left:72px; right:-8px; top:29px; height:3px; border-radius:3px; background:linear-gradient(90deg, var(--c), var(--n));
    -webkit-mask:repeating-linear-gradient(90deg, #000 0 10px, transparent 10px 18px); mask:repeating-linear-gradient(90deg, #000 0 10px, transparent 10px 18px); animation:rail 1.1s linear infinite; opacity:.85; }
  .lhead::before { content:""; position:absolute; right:-17px; top:23px; border:7px solid transparent; border-left:10px solid var(--n); z-index:1; }
  .lane:last-child .lhead::after, .lane:last-child .lhead::before { display:none; }
  @keyframes rail { to { -webkit-mask-position:18px 0; mask-position:18px 0; } }
  @media (prefers-reduced-motion:reduce) { .lhead::after { animation:none; } }
  .lname b { display:block; font-size:15px; font-weight:800; letter-spacing:.14em; text-transform:uppercase; color:var(--c); }
  .lname em { display:block; font-style:normal; font:600 13.5px ui-monospace,Menlo,monospace; color:var(--ink-soft); margin-top:3px; }

  /* ---- the board: each stage is a branch, each job a leaf on it ---- */
  .board { grid-template-columns:repeat(5, minmax(212px, 1fr)); gap:28px; padding:14px 10px 30px 6px; }
  .lane.bcol { background:none; border:0; padding:0; min-height:300px; border-radius:20px; backdrop-filter:none; transition:background .15s, outline-color .15s; outline:2px dashed transparent; outline-offset:10px; }
  .lane.bcol.over { outline-color:var(--c); background:color-mix(in srgb, var(--c) 8%, transparent); border:0; }
  .lbody { margin-left:29px; }
  .lbody > * { position:relative; padding-left:22px; }
  .lbody > *::before { content:""; position:absolute; left:0; top:0; bottom:0; width:2px; background:var(--c); opacity:.45; }
  .lbody > .lname { padding-top:14px; padding-bottom:18px; }
  .leaf { padding-bottom:16px; }
  .leaf::after { content:""; position:absolute; left:0; top:34px; width:22px; height:2px; background:var(--c); opacity:.45; }
  .lbody > .leaf:last-child::before { bottom:auto; height:35px; }
  .bcard { position:relative; margin:0; padding:16px 16px 14px; border-radius:16px; border:1px solid #ffffff14; border-left:3px solid var(--c);
    background:linear-gradient(160deg, color-mix(in srgb, var(--c) 9%, #11171a), #0d1215 55%); box-shadow:0 14px 34px -22px #000; transition:transform .15s, box-shadow .15s, border-color .15s; }
  .bcard::before { content:""; position:absolute; left:-8px; top:29px; width:11px; height:11px; border-radius:50%; background:var(--c); box-shadow:0 0 0 3px #07090a, 0 0 12px var(--c); }
  .bcard:hover { transform:translateY(-3px); border-color:color-mix(in srgb, var(--c) 60%, transparent); box-shadow:0 20px 44px -20px color-mix(in srgb, var(--c) 55%, transparent); }
  .bc-top { align-items:flex-start; font-size:16px; line-height:1.25; } .bc-top b small { color:var(--c); font-size:.85em; font-weight:800; }
  .bc-ref { font:700 10.5px ui-monospace,Menlo,monospace; letter-spacing:.12em; color:var(--c); opacity:.85; margin-bottom:7px; text-transform:uppercase; }
  .bc-cus { font-size:13.5px; margin-top:5px; }
  .bc-meta { margin-top:12px; gap:8px; } .bc-amt { font-size:16px; } .bc-amt.none { color:var(--ink-soft); font-size:13px; font-weight:600; }
  .bc-due { margin-left:auto; padding:3px 9px; border-radius:999px; background:#ffffff0a; font-size:12px; } .bc-due.late { background:#ff4d6a1f; } .bc-due.today { background:#ffc53d1f; color:var(--warn); }
  .bc-act { margin-top:14px; gap:8px; flex-wrap:nowrap; } .bc-act button.go { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:10px 12px; font-size:13.5px; font-weight:800; border-radius:11px; color:var(--n);
    background:color-mix(in srgb, var(--n) 13%, transparent); border:1px solid color-mix(in srgb, var(--n) 40%, transparent); }
  .bc-act button.go:hover { background:color-mix(in srgb, var(--n) 24%, transparent); }
  .bc-act .wabtn { margin-left:0; padding:10px 11px; border-radius:11px; }
  .bempty { border:1px dashed color-mix(in srgb, var(--c) 35%, transparent); border-radius:14px; padding:20px 14px; text-align:center; color:var(--ink-soft); font-size:13px; }

  /* ---- the same line on the dashboard, as one strip you can tap ---- */
  .fstrip { display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:14px; text-decoration:none; color:inherit; margin:0 0 22px; padding:22px 24px 20px; border-radius:18px;
    border:1px solid #ffffff14; background:linear-gradient(180deg, #ffffff09, #ffffff03); transition:border-color .15s; }
  .fstrip:hover { border-color:#3d7bff66; } .fstrip .lane { display:block; } .fstrip .lhead { display:flex; } .fstrip .lname { display:block; margin-top:12px; }
  .fstrip .lhead::after { right:0; } .fstrip .lhead::before { right:-9px; }

  @media (max-width:900px) {
    .layout { grid-template-columns:minmax(0, 1fr); }
    main { padding:16px 14px 60px; } h1 { font-size:25px; }
    .navg { display:none; } .nav a { padding:8px 13px; margin:0; gap:7px; } .nav a svg { flex-basis:15px; width:15px; height:15px; } .nav a.on::before { display:none; }
    .side { padding:10px 12px 8px; }
    .board { grid-template-columns:repeat(5, 84vw); gap:22px; } .lhead::after { right:-4px; } .lhead::before { right:-12px; }
    .fstrip { grid-template-columns:repeat(5, minmax(0, 1fr)); gap:6px; padding:16px 12px; }
    .fstrip .lnode { flex-basis:40px; width:40px; height:40px; font-size:15px; box-shadow:0 0 0 4px color-mix(in srgb, var(--c) 10%, transparent), 0 0 16px color-mix(in srgb, var(--c) 55%, transparent); }
    .fstrip .lhead { height:40px; } .fstrip .lhead::after { left:46px; top:19px; height:2px; } .fstrip .lhead::before { display:none; }
    .fstrip .lname b { font-size:9px; letter-spacing:.04em; } .fstrip .lname em { font-size:9.5px; }
    .ol tr.row { box-shadow:inset 3px 0 0 var(--c, transparent); padding:14px 16px; }
  }
</style>
</head>
<body>
<div class="layout">
  <aside class="side">
    <div class="brand">A3D <span>back office</span></div>
    <button class="findbtn" onclick="openFind()"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M16.500 16.500 21 21" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg><span>Search</span><kbd>/</kbd></button>
    <nav class="nav" id="nav">
      <i class="navg">Work</i>
      <a href="#/" data-route=""><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z"/></svg><span>Dashboard</span></a>
      <a href="#/todo" data-route="todo"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 6h10M10 12h10M10 18h10M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/></svg><span>To-do</span></a>
      <a href="#/board" data-route="board"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h4v16H4zM10 4h4v9h-4zM16 4h4v13h-4z"/></svg><span>Board</span></a>
      <a href="#/orders" data-route="orders"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10"/></svg><span>Orders</span></a>
      <a href="#/calc" data-route="calc"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg><span>Time calculator</span></a>
      <i class="navg">Business</i>
      <a href="#/customers" data-route="customers"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 19v-1a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v1M16 5a3 3 0 0 1 0 6M21 19v-1a4 4 0 0 0-3-4"/></svg><span>Customers</span></a>
      <a href="#/prices" data-route="prices"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12V4h8l10 10-8 8z"/><circle cx="8" cy="9" r="1"/></svg><span>Prices</span></a>
      <a href="#/money" data-route="money"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M16 8c0-2-2-3-4-3s-4 1-4 3 2 3 4 3 4 1 4 3-2 3-4 3-4-1-4-3"/></svg><span>Money</span></a>
      <i class="navg">System</i>
      <a href="#/settings" data-route="settings"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg><span>Settings</span></a>
    </nav>
    <div class="who" id="who"></div>
  </aside>
  <main id="view"><p class="muted">Loading...</p></main>
</div>
<div id="find" hidden onclick="if(event.target===this)closeFind()">
  <div class="findbox">
    <input id="find-q" type="search" placeholder="Search orders, customers, or type what you want to do" autocomplete="off" oninput="findRender(this.value.trim())" onkeydown="findKey(event)">
    <div id="find-list"></div>
  </div>
</div>

<script>
var view = document.getElementById('view');
var CUR = 'XCG';

function api(path, opts) {
  return fetch('/api/admin' + path, Object.assign({ headers: { 'content-type': 'application/json' } }, opts || {}))
    .then(function (r) {
      if (r.status === 403) throw new Error('Your session expired. Reload the page to sign in again.');
      if (!r.ok) return r.json().then(function (j) { throw new Error(j.error || 'Request failed'); });
      return r.json();
    });
}
function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function money(cents) {
  if (cents === null || cents === undefined) return '-';
  return CUR + ' ' + (cents / 100).toFixed(2);
}
function ago(iso) {
  if (!iso) return '';
  var d = new Date(iso.replace(' ', 'T') + 'Z');
  var mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 60) return mins + 'm ago';
  if (mins < 1440) return Math.round(mins / 60) + 'h ago';
  return Math.round(mins / 1440) + 'd ago';
}
function pill(status) {
  return '<span class="pill ' + esc(status) + '">' + esc(status) + '</span>';
}
// Every table goes through here so none of them can push the page sideways.
function wrap(tableHtml) {
  return '<div class="scroll">' + tableHtml + '</div>';
}
function empty(title, line) {
  return '<div class="empty"><b>' + esc(title) + '</b>' + esc(line || '') + '</div>';
}

function setNav(route) {
  var r = String(route).split('?')[0];
  if (r === 'order') r = 'orders';
  if (r === 'customer') r = 'customers';
  var links = document.querySelectorAll('#nav a');
  for (var i = 0; i < links.length; i++) {
    links[i].className = links[i].getAttribute('data-route') === r ? 'on' : '';
  }
}

// ------------------------------------------------------------- dashboard
function flowStrip(orders) {
  var list = (orders || []).filter(function (o) { return o.status !== 'quoted'; });
  return '<a class="fstrip" href="#/board" title="Open the board">' + flowTotals(list).map(function (c) {
    return '<span class="lane s-' + c.key + (c.items.length ? '' : ' idle') + '"><span class="lhead"><span class="lnode">' + c.items.length + '</span></span>' +
      '<span class="lname"><b>' + c.name + '</b><em>' + (c.total ? money(c.total) : c.items.length ? 'No prices yet' : 'Empty') + '</em></span></span>';
  }).join('') + '</a>';
}
function dashboard() {
  window._todoBack = 'dashboard';
  Promise.all([api('/stats'), api('/todo').catch(function () { return { orders: [] }; }), api('/insights').catch(function () { return null; })]).then(function (both) {
    var s = both[0], td = both[1];
    var counts = {};
    s.byStatus.forEach(function (r) { counts[r.status] = r.n; });
    var open = (counts.new || 0) + (counts.quoted || 0) + (counts.approved || 0) + (counts.printing || 0);
    var html = '<div class="head"><div><h1>Dashboard</h1>' +
      '<p class="sub">How the business is doing, and what needs you today.</p></div>' +
      '<div class="bar" style="margin:0"><button class="primary" onclick="newOrder(\'print\')">New 3D print order</button>' +
      '<button onclick="newOrder(\'dev\')">New web/app order</button></div></div>' +
      insightsHtml(both[2]) + flowStrip(td.orders) +
      '<div class="card" style="margin-bottom:18px"><div style="display:flex;justify-content:space-between;align-items:center">' +
      '<h2 style="margin:0">To-do</h2><span><a class="linkish" href="#/board">Board</a> &nbsp; <a class="linkish" href="#/todo">See everything &rarr;</a></span></div>' +
      todoHtml(td.orders, true) + '</div>' +
      '<div class="tiles">' +
      '<div class="tile"><b>' + (counts.new || 0) + '</b><span>new requests waiting</span></div>' +
      '<div class="tile"><b>' + open + '</b><span>open jobs</span></div>' +
      '<div class="tile"><b>' + (s.visits.visitors || 0) + '</b><span>website visitors</span></div>' +
      '<div class="tile"><b>' + s.conversion + '%</b><span>visitors who asked for a quote</span></div>' +
      '</div>';

    html += '<h2>Latest requests</h2><div class="scroll"><table><tr><th>Ref</th><th>Customer</th><th>Status</th><th>When</th></tr>';
    s.recent.forEach(function (o) {
      html += '<tr class="row" onclick="location.hash=\'#/order/' + o.id + '\'"><td><b>' + esc(o.ref) +
        '</b></td><td>' + esc(o.customer_name) + '</td><td>' + pill(o.status) + '</td><td class="muted">' +
        ago(o.created_at) + '</td></tr>';
    });
    if (!s.recent.length) html += '<tr><td colspan="4" class="muted">Nothing yet.</td></tr>';
    html += '</table></div>';

    html += '<div class="grid2"><div><h2>Most visited pages</h2><div class="scroll"><table><tr><th>Page</th><th class="right">Views</th></tr>';
    s.topPages.forEach(function (p) {
      html += '<tr><td>' + esc(p.path) + '</td><td class="right">' + p.n + '</td></tr>';
    });
    if (!s.topPages.length) html += '<tr><td colspan="2" class="muted">No traffic recorded yet.</td></tr>';
    html += '</table></div></div><div><h2>Where they came from</h2><div class="scroll"><table><tr><th>Source</th><th class="right">Visits</th></tr>';
    s.referrers.forEach(function (r) {
      var host = r.referrer;
      try { host = new URL(r.referrer).hostname; } catch (e) {}
      html += '<tr><td>' + esc(host) + '</td><td class="right">' + r.n + '</td></tr>';
    });
    if (!s.referrers.length) html += '<tr><td colspan="2" class="muted">Direct visits only so far.</td></tr>';
    html += '</table></div></div></div>';

    view.innerHTML = html;
  }).catch(showError);
}

// ---------------------------------------------------------------- orders
function orders() {
  var tab = sessionStorage.getItem('a3d.tab') || 'open';
  var kind = sessionStorage.getItem('a3d.kind') || 'all';
  var q = sessionStorage.getItem('a3d.q') || '';
  window._todoBack = 'orders';
  api('/orders?status=all&q=' + encodeURIComponent(q)).then(function (d) {
    var all = d.orders.filter(function (o) { return kind === 'all' || (kind === 'dev' ? o.mode === 'dev' : o.mode !== 'dev'); });
    var TABS = [
      ['open', 'Open', function (o) { return ['new', 'approved', 'printing'].indexOf(o.status) !== -1; }],
      ['quoted', 'Quoted', function (o) { return o.status === 'quoted'; }],
      ['ready', 'Ready', function (o) { return o.status === 'ready'; }],
      ['unpaid', 'Awaiting payment', function (o) { return o.status === 'delivered' && o.payment !== 'full' && amountOf(o) > 0; }],
      ['done', 'Completed', function (o) { return ['paid', 'closed'].indexOf(o.status) !== -1 || (o.status === 'delivered' && (o.payment === 'full' || !amountOf(o))); }],
      ['lost', 'Lost', function (o) { return o.status === 'lost'; }],
      ['all', 'All', function () { return true; }],
    ];
    var html = '<div class="head"><div><h1>Orders</h1><p class="sub">Every order, newest first. Click a row to open it.</p></div>' +
      '<div class="bar" style="margin:0"><button class="primary" onclick="newOrder(\'' + (kind === 'dev' ? 'dev' : 'print') + '\')">+ New order</button></div></div>';
    html += '<div class="olbar"><div class="seg">' + TABS.map(function (t) {
      return '<a href="#/orders" class="' + (t[0] === tab ? 'on' : '') + '" onclick="sessionStorage.setItem(\'a3d.tab\',\'' + t[0] + '\');orders();return false">' +
        t[1] + '<span class="n">' + all.filter(t[2]).length + '</span></a>';
    }).join('') + '</div>' +
      '<div class="seg">' + [['all', 'Everything'], ['print', '3D printing'], ['dev', 'Web &amp; app']].map(function (k) {
        return '<a href="#/orders" class="' + (k[0] === kind ? 'on' : '') + '" onclick="sessionStorage.setItem(\'a3d.kind\',\'' + k[0] + '\');orders();return false">' + k[1] + '</a>';
      }).join('') + '</div>' +
      '<input type="search" id="q" placeholder="Search name, company, reference" value="' + esc(q) + '" onkeydown="if(event.key===\'Enter\')applyFilter()">' +
      (q ? '<button class="ghost" onclick="clearFilter()">Clear</button>' : '') + '</div>';
    var pick = TABS.filter(function (t) { return t[0] === tab; })[0] || TABS[0];
    var list = all.filter(pick[2]);
    if (tab === 'quoted' && list.length) {
      var old = list.filter(function (o) { return waitingDays(o) > 30; }).map(function (o) { return o.id; });
      html += '<div class="qnote"><span>Waiting on the customer. When they say yes, press <b>Move to accepted</b> and it goes to your to-do. The green button sends a follow-up on WhatsApp.</span>' +
        (old.length ? '<button class="ghost" onclick="clearOldQuotes([' + old.join(',') + '])">Clear ' + old.length + ' older than 30 days</button>' : '') + '</div>';
    }
    html += list.length ? olTable('', '', list, tab === 'quoted' ? {} : { created: true, actions: false }) :
      '<div class="card"><p class="muted" style="margin:0">' + (q ? 'No orders match that search.' : 'Nothing here.') + '</p></div>';
    if (d.orders.length >= 200) html += '<p class="muted">Showing the newest 200. Use the search box to find older ones.</p>';
    view.innerHTML = html;
  }).catch(showError);
}
// Walk-ins are stored with a placeholder address so the customer list can key
// on something. It is not an address anybody should ever see or write to.
function shownEmail(email) {
  var e = String(email || '');
  return /@a3d\.local$/i.test(e) ? 'no email' : e;
}
function hasEmail(email) {
  return !!String(email || '') && !/@a3d\.local$/i.test(String(email));
}
function applyFilter() {
  sessionStorage.setItem('a3d.q', document.getElementById('q').value);
  orders();
}
function clearFilter() {
  sessionStorage.removeItem('a3d.status');
  sessionStorage.removeItem('a3d.q');
  orders();
}

// ------------------------------------------------------------- new order
// The counter case: someone walks in, so there is no website form to wait for.
function newOrder(mode) {
  location.hash = '#/new/' + (mode === 'dev' ? 'dev' : 'print');
}

// ------------------------------------------------------ dates for the to-do list
function isoDay(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function dayOffset(n) { var d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); }
function dueLabel(due) {
  if (!due) return { text: 'No date', cls: '' };
  var today = dayOffset(0);
  var diff = Math.round((new Date(due + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000);
  if (diff < 0) return { text: (diff === -1 ? '1 day' : (-diff) + ' days') + ' late', cls: 'late' };
  if (diff === 0) return { text: 'Today', cls: 'today' };
  if (diff === 1) return { text: 'Tomorrow', cls: '' };
  var d = new Date(due + 'T12:00:00');
  return { text: d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }), cls: '' };
}
function whatOf(o) {
  var m = String(o.notes || '').match(/^Order: ([^\n]+)/);
  if (o.mode === 'dev') return o.project_type || 'Web / app project';
  return m ? m[1] : (String(o.notes || '').split('\n')[0].slice(0, 60) || (o.material ? o.material + ' print' : '3D print'));
}
function detailsOf(o) {
  var rest = String(o.notes || '').replace(/^Order: [^\n]*\n?/, '').split('\n')[0];
  return [o.quantity ? o.quantity + 'x' : '', o.material && o.material.indexOf('Not sure') === -1 ? o.material : '', o.colour || '', rest.slice(0, 70)].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- to-do list
var STAGE = { 'new': 'New', quoted: 'Quoted', approved: 'Accepted', printing: 'In progress', ready: 'Ready for pickup', delivered: 'Delivered', paid: 'Paid', closed: 'Closed', lost: 'Lost' };
function stagePill(o) { return '<span class="st s-' + esc(o.status) + '">' + esc(STAGE[o.status] || o.status) + '</span>'; }
function amountOf(o) { return o.price_cents || o.quote_cents || 0; }
function payPill(o) {
  if (o.payment === 'full' || o.status === 'paid') return '<span class="py p-full">Paid</span>';
  if (o.payment === 'half') return '<span class="py p-half">Half paid</span>';
  if (!amountOf(o)) return '<span class="py p-na">No price yet</span>';
  return '<span class="py p-none">Unpaid</span>';
}
function amountCell(o) {
  var v = amountOf(o);
  if (!v) return '<span class="muted">&ndash;</span>';
  var left = o.status === 'paid' || o.payment === 'full' ? 0 : o.payment === 'half' ? v - Math.round(v / 2) : 0;
  return money(v) + (left ? '<small>' + money(left) + ' to pay</small>' : '');
}
// The one thing to do next, so each order has one obvious button.
function nextStep(o) {
  var dev = o.mode === 'dev';
  if (o.status === 'quoted') return { to: 'approved', label: 'Move to accepted' };
  if (['new', 'approved'].indexOf(o.status) !== -1) return { to: 'printing', label: dev ? 'Start work' : 'Start printing' };
  if (o.status === 'printing') return { to: 'ready', label: dev ? 'Mark finished' : 'Mark printed' };
  if (o.status === 'ready') return { to: 'delivered', label: dev ? 'Mark delivered' : 'Picked up' };
  return null;
}
function actionCell(o) {
  var n = nextStep(o);
  var h = n ? '<button class="primary" onclick="event.stopPropagation();todoSet(' + o.id + ',{status:\'' + n.to + '\'})">' + esc(n.label) + '</button>' : '';
  if (o.status === 'quoted') {
    return h + '<button class="ghost" title="Customer said no" onclick="event.stopPropagation();todoSet(' + o.id + ',{status:\'lost\'})">Lost</button>' + waBtn(o, 'quote');
  }
  var cur = o.status === 'paid' ? 'full' : (o.payment || '');
  h += '<select onclick="event.stopPropagation()" onchange="todoSet(' + o.id + ',{payment:this.value})" title="Payment">' +
    '<option value=""' + (cur === '' ? ' selected' : '') + '>Unpaid</option>' +
    '<option value="half"' + (cur === 'half' ? ' selected' : '') + '>Half paid</option>' +
    '<option value="full"' + (cur === 'full' ? ' selected' : '') + '>Paid</option></select>';
  return h + waBtn(o);
}
function dueCell(o) {
  if (o.status === 'ready' || o.status === 'delivered' || o.status === 'paid') {
    return '<td class="c-due none">&ndash;</td>';
  }
  var d = dueLabel(o.due_date);
  return '<td class="c-due ' + (o.due_date ? d.cls : 'none') + '" onclick="event.stopPropagation()" title="Change the date">' +
    '<label style="position:relative;cursor:pointer;display:inline-block">' + esc(o.due_date ? d.text : 'Set date') + ' &#9998;' +
    '<input type="date" value="' + esc(o.due_date || '') + '" onchange="setDue(' + o.id + ', this.value, true)" ' +
    'style="position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;padding:0;margin:0;border:0"></label></td>';
}
function orderRow(o, opts) {
  opts = opts || {};
  var details = detailsOf(o);
  return '<tr class="row s-' + esc(o.status) + '" onclick="location.hash=\'#/order/' + o.id + '\'">' +
    dueCell(o) +
    '<td class="c-ord"><b>' + esc(whatOf(o)) + '</b><small><span class="ref">' + esc(o.ref) + '</span>' +
      (o.source === 'whatsapp' ? '<span class="wa">WA</span>' : '') + (o.files ? ' &middot; ' + o.files + ' file' + (o.files === 1 ? '' : 's') : '') +
      (details ? ' &middot; ' + esc(details) : '') + '</small></td>' +
    '<td class="c-cus">' + esc(o.customer_company || o.customer_name) +
      (o.customer_company && o.customer_company.trim().toLowerCase() !== String(o.customer_name || '').trim().toLowerCase() ? '<small>' + esc(o.customer_name) + '</small>' : '') + '</td>' +
    '<td class="c-amt">' + amountCell(o) + (opts.actions !== false ? '<div style="margin-top:4px">' + payPill(o) + '</div>' : '') + '</td>' +
    (opts.actions === false ? '<td class="c-pay">' + payPill(o) + '</td>' : '') +
    '<td class="c-st">' + stagePill(o) + (o.status === 'quoted' && o.updated_at ? '<small class="wait' + (waitingDays(o) > 7 ? ' cold' : '') + '">' + (waitingDays(o) ? waitingDays(o) + (waitingDays(o) === 1 ? ' day' : ' days') + ' waiting' : 'sent today') + '</small>' : '') + '</td>' +
    (opts.created ? '<td class="c-crt muted">' + ago(o.created_at) + '</td>' : '') +
    (opts.actions === false ? '' : '<td class="c-act">' + actionCell(o) + '</td>') +
    '</tr>';
}
function olTable(title, cls, list, opts) {
  opts = opts || {};
  return '<div class="ol">' + (title ? '<div class="ol-title ' + (cls || '') + '">' + title + ' <span class="n">' + list.length + '</span></div>' : '') +
    '<table><colgroup><col class="w-due"><col><col class="w-cus"><col class="w-amt">' + (opts.actions === false ? '<col class="w-pay">' : '') + '<col class="w-st">' +
    (opts.created ? '<col class="w-crt">' : '') + (opts.actions === false ? '' : '<col class="w-act">') + '</colgroup>' +
    '<thead><tr><th>Due</th><th>Order</th><th>Customer</th><th class="r">Amount</th>' + (opts.actions === false ? '<th>Payment</th>' : '') + '<th>Stage</th>' +
    (opts.created ? '<th>Created</th>' : '') + (opts.actions === false ? '' : '<th></th>') + '</tr></thead><tbody>' +
    list.map(function (o) { return orderRow(o, opts); }).join('') + '</tbody></table></div>';
}
function todoGroups(list) {
  var today = dayOffset(0), tomorrow = dayOffset(1), week = dayOffset(7);
  var g = { late: [], today: [], tomorrow: [], week: [], later: [], nodate: [], ready: [], unpaid: [], quoted: [] };
  list.forEach(function (o) {
    if (o.status === 'quoted') return g.quoted.push(o);
    if (o.status === 'delivered') return g.unpaid.push(o);
    if (o.status === 'ready') return g.ready.push(o);
    if (!o.due_date) return g.nodate.push(o);
    if (o.due_date < today) return g.late.push(o);
    if (o.due_date === today) return g.today.push(o);
    if (o.due_date === tomorrow) return g.tomorrow.push(o);
    if (o.due_date <= week) return g.week.push(o);
    g.later.push(o);
  });
  return g;
}
function todoKpis(list) {
  var g = todoGroups(list), owed = 0;
  list.forEach(function (o) {
    var v = amountOf(o);
    if (!v || o.payment === 'full' || o.status === 'quoted') return;
    owed += o.payment === 'half' ? v - Math.round(v / 2) : v;
  });
  return '<div class="kpis">' +
    '<div class="kpi ' + (g.late.length ? 'bad' : '') + '"><b>' + g.late.length + '</b><span>Overdue</span></div>' +
    '<div class="kpi blue"><b>' + g.today.length + '</b><span>Due today</span></div>' +
    '<div class="kpi"><b>' + (g.tomorrow.length + g.week.length) + '</b><span>Due this week</span></div>' +
    '<div class="kpi ok"><b>' + g.ready.length + '</b><span>Ready for pickup</span></div>' +
    '<a class="kpi" style="text-decoration:none;color:inherit;cursor:pointer" href="#/orders" onclick="sessionStorage.setItem(\'a3d.tab\',\'quoted\')"><b>' + g.quoted.length + '</b><span>Quotes waiting &rsaquo;</span></a>' +
    '<div class="kpi warn"><b>' + money(owed) + '</b><span>Still to collect</span></div></div>';
}
function todoHtml(list, compact) {
  var g = todoGroups(list);
  var sections = [
    ['late', 'Overdue', 'late'], ['today', 'Due today', 'today'], ['tomorrow', 'Due tomorrow', ''], ['week', 'Due this week', ''],
    ['later', 'Later', ''], ['nodate', 'No due date', ''], ['ready', 'Ready for pickup', ''], ['unpaid', 'Delivered, waiting for payment', ''],
  ];
  var html = '', shown = 0;
  sections.forEach(function (sec) {
    var items = g[sec[0]];
    if (!items.length) return;
    if (compact && ['later', 'ready', 'unpaid', 'quoted'].indexOf(sec[0]) !== -1) return;
    html += olTable(sec[1], sec[2], compact ? items.slice(0, 6) : items);
    shown += items.length;
  });
  if (!shown) html = '<div class="card"><p class="muted" style="margin:0">Nothing to do right now. &#127881;</p></div>';
  return html;
}
function todo() {
  api('/todo').then(function (d) {
    window._todoBack = 'todo';
    view.innerHTML = '<div class="head"><div><h1>To-do</h1><p class="sub">' + d.orders.filter(function (o) { return o.status !== 'quoted'; }).length + ' orders to work on, soonest first. Quotes wait in Orders until the customer says yes.</p></div>' +
      '<div class="bar" style="margin:0"><button class="primary" onclick="newOrder(\'print\')">+ New order</button></div></div>' +
      todoKpis(d.orders) + todoHtml(d.orders, false);
  }).catch(showError);
}
function todoSet(id, body) {
  api('/orders/' + id, { method: 'POST', body: JSON.stringify(body) })
    .then(function () { return refreshList(); }).catch(showError);
}
function setDue(id, value, fromList) {
  api('/orders/' + id, { method: 'POST', body: JSON.stringify({ due_date: value || '' }) })
    .then(function () { if (fromList) { return refreshList(); } orderDetail(id); }).catch(showError);
}

// Says whether this order's money has reached QuickBooks, so nothing paid is
// ever missing from the books without it being visible here.
function booksLine(o, quotes) {
  var paidPart = o.payment === 'full' || o.payment === 'half' || o.status === 'paid';
  var q = quotes.filter(function (x) { return x.qbo_invoice_no; })[0];
  var no = o.qbo_invoice_no || (q && q.qbo_invoice_no);
  var full = (o.qbo_invoice_total && o.qbo_paid >= o.qbo_invoice_total - 0.004) || (q && q.qbo_invoice_paid);
  if (no && (full || o.qbo_paid)) {
    var behind = !full && (o.payment === 'full' || o.status === 'paid');
    return '<div class="books ok">&#10003; In QuickBooks: invoice ' + esc(no) + (full ? ', paid' : ', half received') +
      (behind ? ' <button onclick="putInBooks(' + o.id + ')">Record the rest</button>' : '') + '</div>';
  }
  if (!paidPart) return '<div class="books">QuickBooks gets the invoice and the payment as soon as you mark this paid.</div>';
  return '<div class="books warn">Not in QuickBooks yet. <button onclick="putInBooks(' + o.id + ')">Put in QuickBooks</button></div>';
}
function putInBooks(id) {
  api('/orders/' + id + '/books', { method: 'POST' }).then(function () { orderDetail(id); }).catch(function (e) { alert(e.message); });
}

// The order page's stage picker: one line of steps and one clear next button,
// instead of nine raw status buttons.
function stageTrack(o) {
  var dev = o.mode === 'dev';
  var steps = [['new', 'New'], ['approved', 'Accepted'], ['printing', dev ? 'In progress' : 'Printing'], ['ready', dev ? 'Finished' : 'Ready'], ['delivered', dev ? 'Delivered' : 'Picked up']];
  var done = o.status === 'paid' || o.status === 'closed';
  var at = done ? 5 : o.status === 'quoted' ? 0 : Math.max(0, steps.map(function (x) { return x[0]; }).indexOf(o.status));
  if (o.status === 'lost') {
    return '<div class="lostbox"><span>This order is marked as <b>lost</b>: the customer did not go ahead.</span>' +
      '<button onclick="setStatus(' + o.id + ',\'approved\')">Reopen it</button></div>';
  }
  var h = '<div class="flow">' + steps.map(function (x, i) {
    var cls = done ? 'past alldone' : i < at ? 'past' : i === at ? 'now' : '';
    return '<button class="fstep ' + cls + '" title="Move this order to ' + x[1] + '" onclick="setStatus(' + o.id + ',\'' + x[0] + '\')"><i>' + (cls.indexOf('past') === 0 ? '&#10003;' : i + 1) + '</i><span>' + x[1] + '</span>' +
      '<small>' + (cls === 'now' ? (o.status === 'quoted' ? 'Quoted' : 'Now') : '') + '</small></button>';
  }).join('') + '</div>';
  var n = nextStep(o);
  var paidFull = o.payment === 'full' || o.status === 'paid';
  h += '<div class="bar tnext">';
  if (o.status === 'quoted') h += '<span class="muted">Quote sent, waiting on the customer.</span>';
  if (done) h += '<span class="tdone">&#10003; All done: ' + (dev ? 'delivered' : 'picked up') + ' and paid.</span>';
  else if (n) h += '<button class="primary big" onclick="setStatus(' + o.id + ',\'' + n.to + '\')">' + esc(n.label) + ' &rarr;</button>';
  if (!done && !paidFull) h += '<button onclick="payState(' + o.id + ',\'full\')">Mark as paid</button>';
  if (!done && paidFull) h += '<span class="tdone">&#10003; Paid</span>';
  if (!done) h += '<button class="ghost tlost" onclick="setStatus(' + o.id + ',\'lost\')">Customer cancelled</button>';
  return h + '</div><p class="fhint">Made a mistake? Tap any step to jump back to it.</p>';
}

// ------------------------------------------------------------- whatsapp
// Curacao numbers are often saved as seven digits, so fill in the country code.
function waPhone(p) {
  var d = String(p || '').replace(/[^0-9]/g, '').replace(/^00/, '');
  if (!d) return '';
  if (d.length === 7) d = '5999' + d;
  else if (d.length === 8 && d.charAt(0) === '9') d = '599' + d;
  return d.length >= 10 ? d : '';
}
function leftOf(o) {
  var v = amountOf(o);
  if (!v || o.status === 'paid' || o.payment === 'full') return 0;
  return o.payment === 'half' ? v - Math.round(v / 2) : v;
}
var WA_LABEL = { quote: 'Follow up on quote', ready: 'Ready for pickup', pay: 'Payment reminder', update: 'Message customer' };
function waKind(o) {
  if (o.status === 'quoted') return 'quote';
  if (o.status === 'ready') return 'ready';
  if (o.status === 'delivered' && leftOf(o)) return 'pay';
  return 'update';
}
function waText(o, kind) {
  var name = String(o.customer_name || '').trim().split(' ')[0];
  var hi = 'Hi' + (name ? ' ' + name : '') + ', ';
  var what = whatOf(o) + ' (' + o.ref + ')';
  var v = amountOf(o), left = leftOf(o);
  if (kind === 'quote') return hi + 'just following up on the quote for ' + what + (v ? ', ' + money(v) : '') + '. Would you like to go ahead? Let me know and I will get started right away.';
  if (kind === 'ready') return hi + 'good news! Your order ' + what + ' is ready for pickup at A3D Printing.' + (left ? ' The amount to pay is ' + money(left) + '.' : '') + ' Let me know when you are coming by.';
  if (kind === 'pay') return hi + 'a friendly reminder about ' + what + '. There is still ' + money(left) + ' open. Thank you!';
  return hi + 'about your order ' + what + ': ';
}
function waHref(o, kind) {
  var ph = waPhone(o.customer_phone);
  return ph ? 'https://wa.me/' + ph + '?text=' + encodeURIComponent(waText(o, kind || waKind(o))) : '';
}
function waBtn(o, kind, label) {
  var href = waHref(o, kind);
  if (!href) return '';
  return '<a class="wabtn" target="_blank" rel="noopener" href="' + esc(href) + '" onclick="event.stopPropagation()" title="' + esc(WA_LABEL[kind || waKind(o)]) + '">' +
    '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z"/></svg>' +
    (label ? '<span>' + esc(label) + '</span>' : '') + '</a>';
}
function refreshList() {
  var b = window._todoBack;
  return b === 'todo' ? todo() : b === 'orders' ? orders() : b === 'board' ? board() : dashboard();
}
function waitingDays(o) {
  var t = Date.parse(String(o.updated_at || o.created_at || '').replace(' ', 'T') + 'Z');
  return t ? Math.max(0, Math.floor((Date.now() - t) / 86400000)) : 0;
}
function clearOldQuotes(ids) {
  if (!confirm('Mark ' + ids.length + ' quote' + (ids.length === 1 ? '' : 's') + ' older than 30 days as lost? You can still find them under Lost.')) return;
  Promise.all(ids.map(function (id) { return api('/orders/' + id, { method: 'POST', body: JSON.stringify({ status: 'lost' }) }); }))
    .then(orders).catch(showError);
}

// -------------------------------------------------------------- invoice
// The invoice lives on the order: make it here, open it, send it on.
function invoiceNo(o, d) {
  var q = (d.quotes || []).filter(function (x) { return x.qbo_invoice_no; })[0];
  return (q && q.qbo_invoice_no) || o.qbo_invoice_no || '';
}
function invRow(desc, qty, price) {
  return '<div class="invrow" style="display:flex;gap:6px;margin-bottom:6px">' +
    '<input class="iv-d" placeholder="What" value="' + esc(desc || '') + '" style="flex:3;min-width:0">' +
    '<input class="iv-q" inputmode="decimal" placeholder="Qty" value="' + esc(qty || 1) + '" style="flex:1;min-width:0" oninput="invTotal()">' +
    '<input class="iv-p" inputmode="decimal" placeholder="Each" value="' + esc(price || '') + '" style="flex:1.3;min-width:0" oninput="invTotal()"></div>';
}
function invoiceCard(o, d) {
  var no = invoiceNo(o, d), h = '<div class="card" id="invcard" style="margin-top:16px">';
  if (no) {
    invoiceFetch(o.id);
    return h + '<h2 style="margin-top:0">Invoice ' + esc(no) + '</h2><p class="muted" style="margin-top:0">In QuickBooks. Send it straight from here.</p><div class="bar">' +
      '<button class="primary" onclick="invoiceSend(' + o.id + ',\'' + esc(no) + '\')">Send to client</button>' +
      '<a class="linkish" href="/api/admin/orders/' + o.id + '/invoice.pdf" target="_blank" rel="noopener">Open PDF</a></div></div>';
  }
  var q = (d.quotes || [])[0];
  if (q) {
    return h + '<h2 style="margin-top:0">Invoice</h2><p class="muted" style="margin-top:0">No invoice yet. It is made from the latest quote, ' + money(q.total_cents) + '.</p>' +
      '<div class="bar"><button class="primary" onclick="invoiceFromQuote(' + o.id + ',' + q.id + ', this)">Make invoice</button></div></div>';
  }
  var qty = /^[0-9]+$/.test(String(o.quantity || '')) ? Number(o.quantity) : 1, each = '';
  if (o.price_cents) each = (Math.round(o.price_cents / 1.06 / qty) / 100).toFixed(2);
  setTimeout(invTotal, 0);
  return h + '<h2 style="margin-top:0">Invoice</h2><p class="muted" style="margin-top:0">No invoice yet. Check the lines, then make it.</p>' +
    '<div id="invrows">' + invRow(whatOf(o), qty, each) + '</div>' +
    '<div class="bar"><button class="ghost" onclick="document.getElementById(\'invrows\').insertAdjacentHTML(\'beforeend\', invRow(\'\', 1, \'\'))">+ Line</button>' +
    '<label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="invtax" checked onchange="invTotal()"> Add 6% OB</label>' +
    '<b id="invtotal"></b></div>' +
    '<div class="bar"><button class="primary" onclick="invoiceMake(' + o.id + ', this)">Make invoice</button></div></div>';
}
function invLines() {
  return [].map.call(document.querySelectorAll('#invrows .invrow'), function (r) {
    return { description: r.querySelector('.iv-d').value.trim(), qty: Number(String(r.querySelector('.iv-q').value).replace(',', '.')),
      unit_cents: Math.round(Number(String(r.querySelector('.iv-p').value).replace(',', '.')) * 100) };
  }).filter(function (l) { return l.description || l.unit_cents; });
}
function invTotal() {
  var el = document.getElementById('invtotal'); if (!el) return;
  var sub = 0; invLines().forEach(function (l) { sub += Math.round((l.qty || 0) * (l.unit_cents || 0)); });
  var tax = document.getElementById('invtax').checked ? Math.round(sub * 6 / 100) : 0;
  el.textContent = sub ? 'Total ' + money(sub + tax) : '';
}
function invoiceMake(id, btn) {
  var lines = invLines();
  if (!lines.length || lines.some(function (l) { return !l.description || !(l.qty > 0) || !(l.unit_cents >= 0) || isNaN(l.unit_cents); })) return showError(new Error('Fill in what, how many and the price for every line.'));
  btn.disabled = true; btn.textContent = 'Making it...';
  api('/orders/' + id + '/quote', { method: 'POST', body: JSON.stringify({ lines: lines, tax: document.getElementById('invtax').checked, withPaymentLink: false, keepStatus: true }) })
    .then(function (r) { return api('/quotes/' + r.quote.id + '/invoice', { method: 'POST' }); })
    .then(function () { orderDetail(id); })
    .catch(function (e) { btn.disabled = false; btn.textContent = 'Make invoice'; showError(e); });
}
function invoiceFromQuote(id, quoteId, btn) {
  btn.disabled = true; btn.textContent = 'Making it...';
  api('/quotes/' + quoteId + '/invoice', { method: 'POST' }).then(function () { orderDetail(id); })
    .catch(function (e) { btn.disabled = false; btn.textContent = 'Make invoice'; showError(e); });
}
// The PDF is fetched as soon as the order opens, so the share sheet can come
// up the moment he taps: phones only allow sharing right after a tap.
var _invPdf = {};
function invoiceFetch(id) {
  _invPdf[id] = fetch('/api/admin/orders/' + id + '/invoice.pdf').then(function (r) {
    if (!r.ok) throw new Error('Could not get the invoice PDF from QuickBooks.');
    var m = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '');
    return r.blob().then(function (b) { return new File([b], m ? m[1] : 'Invoice.pdf', { type: 'application/pdf' }); });
  });
  _invPdf[id].catch(function () {});
  return _invPdf[id];
}
function invoiceSend(id, no) {
  (_invPdf[id] || invoiceFetch(id)).then(function (file) {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file], title: 'Invoice ' + no, text: 'Invoice ' + no + ' from A3D Printing' }).catch(function (e) { if (e && e.name !== 'AbortError') throw e; });
    }
    var a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
  }).catch(showError);
}

// ---------------------------------------------------------------- board
var BOARD = [['new', 'New'], ['approved', 'Accepted'], ['printing', 'In progress'], ['ready', 'Ready for pickup'], ['delivered', 'To collect']];
// The colour of a stage is the same everywhere: the board, the lists, the flow.
var NEXT_STAGE = { 'new': 'approved', approved: 'printing', printing: 'ready', ready: 'delivered' };
// One job on the board: a leaf on its stage's branch.
function boardCard(o) {
  var d = dueLabel(o.due_date), n = nextStep(o), v = amountOf(o);
  var showDue = o.due_date && ['new', 'approved', 'printing'].indexOf(o.status) !== -1;
  return '<div class="leaf"><div class="bcard" draggable="true" ondragstart="boardDrag(event,' + o.id + ')" ondragend="boardDragEnd()" onclick="location.hash=\'#/order/' + o.id + '\'">' +
    '<div class="bc-ref">' + esc(o.ref) + (o.mode === 'dev' ? ' &middot; web &amp; app' : '') + '</div>' +
    '<div class="bc-top"><b>' + (/^[0-9]+$/.test(String(o.quantity || '')) ? '<small>' + o.quantity + ' &times;</small> ' : '') + esc(whatOf(o)) + '</b></div>' +
    '<div class="bc-cus">' + esc(o.customer_company || o.customer_name) + '</div>' +
    '<div class="bc-meta">' + (v ? '<span class="bc-amt">' + money(v) + '</span>' : '<span class="bc-amt none">No price</span>') + (v ? payPill(o) : '') +
    (showDue ? '<span class="bc-due ' + d.cls + '">' + esc(d.text) + '</span>' : '') + '</div>' +
    '<div class="bc-act">' + (n ? '<button class="go" onclick="event.stopPropagation();todoSet(' + o.id + ',{status:\'' + n.to + '\'})">' + esc(n.label) + ' &rarr;</button>' : '') +
    (leftOf(o) ? '<button class="go pay" onclick="event.stopPropagation();boardPay(' + o.id + ',\'' + esc(o.ref) + '\',' + v + ')">Paid &#10003;</button>' : '') + waBtn(o) + '</div></div></div>';
}
// Paid straight from the board. It asks first: one tap here writes the
// invoice and the payment into QuickBooks.
function boardPay(id, ref, cents) {
  if (!confirm('Mark ' + ref + ' paid in full, ' + money(cents) + '?')) return;
  todoSet(id, { payment: 'full' });
}
// The stages as one line, left to right: a node per stage with its count and
// money, joined by a moving rail. The board hangs its jobs under each node;
// the dashboard shows the line alone.
function flowTotals(list) {
  return BOARD.map(function (c) {
    var items = list.filter(function (o) { return o.status === c[0]; }), total = 0;
    items.forEach(function (o) { total += c[0] === 'delivered' ? leftOf(o) : amountOf(o); });
    return { key: c[0], name: c[1], items: items, total: total };
  });
}
function boardDrag(ev, id) {
  ev.dataTransfer.setData('text/plain', String(id));
  ev.dataTransfer.effectAllowed = 'move';
  window._dragId = id;
  document.body.classList.add('dragging');
}
function boardDragEnd() {
  document.body.classList.remove('dragging');
  [].forEach.call(document.querySelectorAll('.bcol.over'), function (c) { c.classList.remove('over'); });
}
function boardDrop(ev, status) {
  ev.preventDefault();
  var id = Number(ev.dataTransfer.getData('text/plain')) || window._dragId;
  boardDragEnd();
  if (id) todoSet(id, { status: status });
}
function board() {
  window._todoBack = 'board';
  var kind = sessionStorage.getItem('a3d.kind') || 'all';
  api('/todo').then(function (d) {
    var list = d.orders.filter(function (o) { return o.status !== 'quoted' && (kind === 'all' || (kind === 'dev' ? o.mode === 'dev' : o.mode !== 'dev')); });
    var worth = 0;
    list.forEach(function (o) { worth += o.status === 'delivered' ? leftOf(o) : amountOf(o); });
    var html = '<div class="head"><div><h1>Board</h1><p class="sub">' + list.length + (list.length === 1 ? ' job' : ' jobs') + ' in the flow' + (worth ? ', worth ' + money(worth) : '') + '. Jobs move left to right: drag a card to the next branch, or press its button.</p></div>' +
      '<div class="bar" style="margin:0"><button class="primary" onclick="newOrder(\'print\')">+ New order</button></div></div>' +
      '<div class="olbar"><div class="seg">' + [['all', 'Everything'], ['print', '3D printing'], ['dev', 'Web &amp; app']].map(function (k) {
        return '<a href="#/board" class="' + (k[0] === kind ? 'on' : '') + '" onclick="sessionStorage.setItem(\'a3d.kind\',\'' + k[0] + '\');board();return false">' + k[1] + '</a>';
      }).join('') + '</div></div><div class="board">';
    flowTotals(list).forEach(function (c) {
      html += '<div class="bcol lane s-' + c.key + (c.items.length ? '' : ' idle') + '" ondragover="event.preventDefault();this.classList.add(\'over\')" ondragleave="this.classList.remove(\'over\')" ondrop="boardDrop(event,\'' + c.key + '\')">' +
        '<div class="lhead"><span class="lnode">' + c.items.length + '</span></div>' +
        '<div class="lbody"><div class="lname"><b>' + c.name + '</b><em>' + (c.total ? money(c.total) : c.items.length ? 'No prices yet' : 'Empty') + '</em></div>' +
        (c.items.length ? c.items.map(boardCard).join('') : '<div class="leaf"><div class="bempty">Drop a job here</div></div>') + '</div></div>';
    });
    view.innerHTML = html + '</div>';
    // Stay on the branch he was looking at. Redrawing used to throw the
    // phone back to New after every button.
    var el = view.querySelector('.board');
    if (el) {
      if (window._boardX) { el.style.scrollSnapType = 'none'; el.scrollLeft = window._boardX; el.style.scrollSnapType = ''; }
      el.addEventListener('scroll', function () { window._boardX = el.scrollLeft; }, { passive: true });
    }
  }).catch(showError);
}

// ------------------------------------------------------------- insights
function spark(vals) {
  var max = Math.max.apply(null, vals.concat([1])), w = 9, h = 34;
  return '<svg class="spark" viewBox="0 0 ' + (vals.length * w) + ' ' + h + '" aria-hidden="true">' + vals.map(function (v, i) {
    var bh = Math.max(2, Math.round(v / max * h));
    return '<rect x="' + (i * w + 1) + '" y="' + (h - bh) + '" width="' + (w - 3) + '" height="' + bh + '" rx="1.500"' + (i === vals.length - 1 ? ' class="now"' : '') + '></rect>';
  }).join('') + '</svg>';
}
function delta(now, before) {
  if (!before) return now ? '<em class="up">new this month</em>' : '<em>no change</em>';
  var p = Math.round((now - before) / before * 100);
  return '<em class="' + (p >= 0 ? 'up' : 'down') + '">' + (p >= 0 ? '&#9650; ' : '&#9660; ') + Math.abs(p) + '% vs last month</em>';
}
function insightsHtml(i) {
  if (!i) return '';
  return '<div class="ins">' +
    '<div class="in big"><span>Received this month</span><b>' + money(i.month.received) + '</b>' + delta(i.month.received, i.last.received) + spark(i.weeks) + '</div>' +
    '<div class="in"><span>Orders this month</span><b>' + i.month.orders + '</b>' + delta(i.month.orders, i.last.orders) + '</div>' +
    '<div class="in"><span>Quotes that become orders</span><b>' + (i.winRate === null ? '&ndash;' : i.winRate + '%') + '</b><em>' + (i.decided ? 'last 90 days' : 'not enough yet') + '</em></div>' +
    '<div class="in"><span>Average order</span><b>' + (i.average ? money(i.average) : '&ndash;') + '</b><em>last 90 days</em></div>' +
    '<a class="in link" href="#/orders" onclick="sessionStorage.setItem(\'a3d.tab\',\'quoted\')"><span>Quotes waiting</span><b>' + i.quotes.waiting + '</b>' +
      '<em class="' + (i.quotes.cold ? 'down' : '') + '">' + (i.quotes.cold ? i.quotes.cold + ' over a week old' : i.quotes.value ? money(i.quotes.value) + ' on the table' : 'all fresh') + '</em></a>' +
    '</div>';
}

// --------------------------------------------------------------- search
var findState = { timer: 0, items: [], sel: 0, customers: null };
function openFind() {
  var el = document.getElementById('find');
  el.hidden = false;
  var inp = document.getElementById('find-q');
  inp.value = '';
  findRender('');
  setTimeout(function () { inp.focus(); }, 30);
  if (!findState.customers) api('/customers').then(function (d) { findState.customers = d.customers; }).catch(function () {});
}
function closeFind() { document.getElementById('find').hidden = true; }
function findGo(i) {
  var it = findState.items[i];
  if (!it) return;
  closeFind();
  if (it.run) return it.run();
  location.hash = it.hash;
}
function findDraw() {
  var box = document.getElementById('find-list');
  box.innerHTML = findState.items.length ? findState.items.map(function (it, i) {
    return '<a class="fi' + (i === findState.sel ? ' on' : '') + '" onclick="findGo(' + i + ')"><span class="fk">' + it.kind + '</span><b>' + esc(it.title) + '</b><small>' + esc(it.sub || '') + '</small></a>';
  }).join('') : '<p class="muted" style="margin:14px 16px">Nothing found.</p>';
}
function findRender(q) {
  var quick = [
    { kind: 'Do', title: 'New 3D print order', run: function () { newOrder('print'); } },
    { kind: 'Do', title: 'New web or app order', run: function () { newOrder('dev'); } },
    { kind: 'Go', title: 'To-do', hash: '#/todo' }, { kind: 'Go', title: 'Board', hash: '#/board' },
    { kind: 'Go', title: 'Orders', hash: '#/orders' }, { kind: 'Go', title: 'Money', hash: '#/money' }, { kind: 'Go', title: 'Time calculator', hash: '#/calc' },
    { kind: 'Go', title: 'Customers', hash: '#/customers' }, { kind: 'Go', title: 'Settings', hash: '#/settings' },
  ];
  var low = q.toLowerCase();
  findState.sel = 0;
  if (!q) { findState.items = quick; return findDraw(); }
  var cust = (findState.customers || []).filter(function (c) {
    return [c.name, c.company, c.phone, c.email].join(' ').toLowerCase().indexOf(low) !== -1;
  }).slice(0, 5).map(function (c) {
    return { kind: 'Customer', title: c.company || c.name, sub: [c.company ? c.name : '', c.phone || '', c.orders + ' order' + (c.orders === 1 ? '' : 's')].filter(Boolean).join(' · '), hash: '#/customer/' + c.id };
  });
  var acts = quick.filter(function (a) { return a.title.toLowerCase().indexOf(low) !== -1; });
  findState.items = cust.concat(acts);
  findDraw();
  clearTimeout(findState.timer);
  findState.timer = setTimeout(function () {
    api('/orders?status=all&q=' + encodeURIComponent(q)).then(function (d) {
      if (document.getElementById('find-q').value !== q) return;
      var ords = d.orders.slice(0, 8).map(function (o) {
        return { kind: 'Order', title: whatOf(o) + ' · ' + (o.customer_company || o.customer_name), sub: o.ref + ' · ' + (STAGE[o.status] || o.status) + (amountOf(o) ? ' · ' + money(amountOf(o)) : ''), hash: '#/order/' + o.id };
      });
      findState.items = ords.concat(cust).concat(acts);
      findDraw();
    }).catch(function () {});
  }, 220);
}
function findKey(ev) {
  if (ev.key === 'Escape') return closeFind();
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault();
    var n = findState.items.length || 1;
    findState.sel = (findState.sel + (ev.key === 'ArrowDown' ? 1 : n - 1)) % n;
    return findDraw();
  }
  if (ev.key === 'Enter') { ev.preventDefault(); findGo(findState.sel); }
}
document.addEventListener('keydown', function (ev) {
  var t = ev.target, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
  if ((ev.key === 'k' && (ev.metaKey || ev.ctrlKey)) || (ev.key === '/' && !typing)) { ev.preventDefault(); openFind(); }
});
// Coming back to the app after a while shows fresh lists, not stale ones.
var hiddenAt = 0;
document.addEventListener('visibilitychange', function () {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  var first = location.hash.replace(/^#\/?/, '').split('/')[0];
  var a = document.activeElement;
  if (hiddenAt && Date.now() - hiddenAt > 30000 && ['', 'todo', 'orders', 'board'].indexOf(first) !== -1 &&
      document.getElementById('find').hidden && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) route();
});

// ---------------------------------------------------------------- money
var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function moneyChart(received, booked) {
  var max = Math.max.apply(null, received.concat(booked).concat([1]));
  var W = 720, H = 220, pad = 24, bw = (W - pad) / 12;
  var svg = '<svg class="mchart" viewBox="0 0 ' + W + ' ' + (H + 22) + '" role="img" aria-label="Money received per month">';
  for (var i = 0; i < 12; i++) {
    var x = pad + i * bw + bw * 0.15, w = bw * 0.7;
    var hb = Math.round((booked[i] / max) * H), hr = Math.round((received[i] / max) * H);
    svg += '<rect class="ghost" x="' + x + '" y="' + (H - hb) + '" width="' + w + '" height="' + hb + '" rx="4"><title>' + MONTHS[i] + ': ' + money(booked[i]) + ' in orders</title></rect>';
    svg += '<rect class="bar" x="' + (x + w * 0.18) + '" y="' + (H - hr) + '" width="' + (w * 0.64) + '" height="' + hr + '" rx="3"><title>' + MONTHS[i] + ': ' + money(received[i]) + ' received</title></rect>';
    svg += '<text x="' + (x + w / 2) + '" y="' + (H + 16) + '" text-anchor="middle">' + MONTHS[i] + '</text>';
    if (received[i]) svg += '<text x="' + (x + w / 2) + '" y="' + Math.max(12, H - hr - 5) + '" text-anchor="middle">' + Math.round(received[i] / 100) + '</text>';
  }
  return svg + '</svg>';
}
function moneyRows(list) {
  if (!list.length) return '<p class="muted">Nothing yet.</p>';
  var max = list[0].cents || 1;
  return list.map(function (r) {
    return '<div class="mrow"><span>' + esc(r.name) + '</span><span class="bar-bg"><i style="width:' + Math.max(3, Math.round(r.cents / max * 100)) + '%"></i></span><b>' + money(r.cents) + '</b></div>';
  }).join('');
}
function moneyPage(yr) {
  api('/money' + (yr ? '?year=' + encodeURIComponent(yr) : '')).then(function (m) {
    var t = m.totals;
    var html = '<div class="head"><div><h1>Money</h1><p class="sub">What came in, from paid quotes and the orders you marked Paid or Paid half.</p></div></div>' +
      '<div class="yearbar">' + m.years.map(function (y) { return '<a href="#/money/' + y + '" class="' + (y === m.year ? 'on' : '') + '">' + y + '</a>'; }).join('') + '</div>' +
      '<div class="tiles">' +
      '<div class="tile big"><b>' + money(t.received) + '</b><span>received in ' + m.year + '</span></div>' +
      '<div class="tile"><b>' + money(t.booked) + '</b><span>in orders taken in ' + m.year + '</span></div>' +
      '<div class="tile"><b>' + money(t.owed) + '</b><span>still to be paid (all orders)</span></div>' +
      '<div class="tile"><b>' + t.orders + '</b><span>orders, about ' + money(t.average) + ' each</span></div>' +
      '</div>' +
      '<div class="card" style="margin-top:16px"><h2 style="margin-top:0">' + m.year + ' month by month</h2>' + moneyChart(m.received, m.booked) +
      '<p class="muted" style="margin:6px 0 0">Dark bars: money received. Light bars: value of the orders taken that month.</p></div>' +
      '<div class="mgrid">' +
      '<div class="card"><h2 style="margin-top:0">Where it came from</h2>' + moneyRows(m.bySource) + '</div>' +
      '<div class="card"><h2 style="margin-top:0">What sells</h2>' + moneyRows(m.byWhat) + '</div>' +
      '<div class="card"><h2 style="margin-top:0">Best customers</h2>' + moneyRows(m.topCustomers) + '</div>' +
      '<div class="card"><h2 style="margin-top:0">Still to be paid</h2>' + (m.owed.length ? m.owed.map(function (o) {
        return '<div class="mrow"><a href="#/order/' + o.id + '">' + esc(o.name) + ' <span class="muted">' + esc(o.what) + (o.payment === 'half' ? ', half paid' : '') + '</span></a><b>' + money(o.owed) + '</b></div>';
      }).join('') : '<p class="muted">Everyone has paid. &#127881;</p>') + '</div>' +
      '</div>' +
      '<div class="card" style="margin-top:16px"><h2 style="margin-top:0">Latest payments in ' + m.year + '</h2>' + (m.recent.length ? m.recent.map(function (x) {
        return '<div class="mrow"><a href="#/order/' + x.id + '">' + esc(x.name) + ' <span class="muted">' + esc(x.ref) + ', ' + esc(x.how) + ', ' + esc(String(x.at || '').slice(0, 10)) + '</span></a><b>' + money(x.cents) + '</b></div>';
      }).join('') : '<p class="muted">No payments recorded in ' + m.year + ' yet. Mark orders Paid on the to-do list and they show up here.</p>') + '</div>' +
      '<p class="muted" style="margin-top:14px">All time received: <b>' + money(t.allTime) + '</b></p>';
    view.innerHTML = html;
  }).catch(showError);
}

// ---------------------------------------------------------- new order form
function newOrderForm(mode) {
  mode = mode === 'dev' ? 'dev' : 'print';
  var things = ['Keychains', 'Coasters', 'Phone stand', 'Sign or logo', 'Trophy or award', 'Car part', 'Replacement part', 'Print their file', 'Printer repair', 'Something else'];
  var html = '<div class="head"><div><h1>New ' + (mode === 'dev' ? 'web / app' : '3D print') + ' order</h1>' +
    '<p class="sub">For people who message or call you. It goes on your to-do list.</p></div></div>' +
    '<form class="card form" id="nof" onsubmit="return submitNewOrder(event,\'' + mode + '\')">' +
    '<label>Customer name<input name="name" required autocomplete="off"></label>' +
    '<label>Phone / WhatsApp <span class="muted">optional</span><input name="phone" type="tel"></label>';
  if (mode === 'print') {
    html += '<label>What do they want?<div class="chips">' + things.map(function (t) {
      return '<label><input type="radio" name="product" value="' + t + '"><span>' + t + '</span></label>';
    }).join('') + '</div></label>';
  } else {
    html += '<label>What kind of project?<input name="project_type" placeholder="website, app, webshop..."></label>';
  }
  html += '<label>Details<textarea name="notes" rows="3" placeholder="' + (mode === 'dev' ? 'What they want built' : 'Size, logo, text, anything to remember') + '"></textarea></label>';
  if (mode === 'print') {
    html += '<label>Quantity<input name="quantity" inputmode="numeric" placeholder="e.g. 25"></label>' +
      '<label>Colour<input name="colour" placeholder="e.g. black"></label>' +
      '<label>Material<select name="material" style="display:block;width:100%;margin-top:6px"><option value="">Not decided</option><option>PLA</option><option>PETG</option><option>TPU (flexible)</option><option>ABS</option><option>ASA (outdoor / UV-stable)</option><option>Resin (SLA)</option></select></label>';
  }
  html += '<label>Due date<input type="date" name="due_date" id="nof-due"></label>' +
    '<div class="quick-dates">' +
    '<button type="button" class="small" onclick="document.getElementById(\'nof-due\').value=dayOffset(0)">Today</button>' +
    '<button type="button" class="small" onclick="document.getElementById(\'nof-due\').value=dayOffset(1)">Tomorrow</button>' +
    '<button type="button" class="small" onclick="document.getElementById(\'nof-due\').value=dayOffset(3)">In 3 days</button>' +
    '<button type="button" class="small" onclick="document.getElementById(\'nof-due\').value=dayOffset(7)">Next week</button></div>' +
    '<label>Agreed price <span class="muted">optional, ' + CUR + '</span><input name="price" inputmode="decimal" placeholder="e.g. 50"></label>' +
    '<label>Files <span class="muted">STL, 3MF, photos, anything they sent you</span></label>' +
    '<div class="dropzone" id="nof-drop" tabindex="0" role="button">' +
    '<div class="dz-icon">&#8679;</div><b>Tap to add files</b><span class="muted">or drag them in here</span>' +
    '<input type="file" id="nof-files" multiple style="display:none"></div>' +
    '<div id="nof-list" class="dz-list"></div>' +
    '<label>Email <span class="muted">optional</span><input name="email" type="email"></label>' +
    '<label>Company <span class="muted">optional</span><input name="company"></label>' +
    '<div class="bar" style="margin-top:14px"><button class="primary" type="submit" id="nof-go">Save order</button>' +
    '<button type="button" onclick="history.back()">Cancel</button></div><p class="muted" id="nof-msg"></p></form>';
  view.innerHTML = html;
  window._nofFiles = [];
  var drop = document.getElementById('nof-drop'), input = document.getElementById('nof-files');
  var add = function (list) { for (var i = 0; i < list.length; i++) window._nofFiles.push(list[i]); renderNofFiles(); };
  drop.addEventListener('click', function () { input.click(); });
  drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', function () { add(input.files); input.value = ''; });
  ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files) add(e.dataTransfer.files); });
}
function renderNofFiles() {
  var el = document.getElementById('nof-list'); if (!el) return;
  el.innerHTML = window._nofFiles.map(function (f, i) {
    var size = f.size > 1048576 ? (f.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(f.size / 1024)) + ' KB';
    return '<div class="dz-file"><span>' + esc(f.name) + '</span><span class="muted">' + size +
      ' <button type="button" class="small" onclick="window._nofFiles.splice(' + i + ',1);renderNofFiles()">Remove</button></span></div>';
  }).join('');
}
function submitNewOrder(ev, mode) {
  ev.preventDefault();
  var f = document.getElementById('nof'), go = document.getElementById('nof-go'), msg = document.getElementById('nof-msg');
  var fd = new FormData(f);
  fd.set('mode', mode);
  var files = window._nofFiles || [];
  for (var i = 0; i < files.length; i++) fd.append('files', files[i]);
  go.disabled = true;
  msg.textContent = files.length ? 'Saving and uploading ' + files.length + ' file' + (files.length === 1 ? '' : 's') + '...' : 'Saving...';
  api('/orders', { method: 'POST', body: fd, headers: {} })
    .then(function (r) { if (r.warning) alert(r.warning); location.hash = '#/todo'; })
    .catch(function (e) { go.disabled = false; msg.textContent = ''; alert(e.message); });
  return false;
}
function addFiles(id, input) {
  if (!input.files.length) return;
  var fd = new FormData();
  for (var i = 0; i < input.files.length; i++) fd.append('files', input.files[i]);
  input.disabled = true;
  api('/orders/' + id + '/files', { method: 'POST', body: fd, headers: {} })
    .then(function () { orderDetail(id); }).catch(function (e) { input.disabled = false; alert(e.message); });
}

// ----------------------------------------------------------- order detail
var current = null;
function jumpTo(id) { var el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
// The top of the order page. One look answers: what is it, for whom, where is
// it in the flow (left to right), and the four numbers that matter.
function orderHero(o, d) {
  var dev = o.mode === 'dev';
  var qty = String(o.quantity || '').trim();
  var who = o.customer_company || o.customer_name;
  var also = o.customer_company && String(o.customer_company).toLowerCase() !== String(o.customer_name || '').toLowerCase() ? o.customer_name : '';
  var h = '<div class="ohero"><div class="ohead"><div>' +
    '<p class="oref"><span class="dot ' + (dev ? 'dev' : 'print') + '"></span><b>' + esc(o.ref) + '</b> &middot; ' + (dev ? 'Web &amp; app dev' : '3D printing') +
    (o.source === 'counter' ? ' &middot; added by hand' : o.source === 'whatsapp' ? ' &middot; <span class="wa">WhatsApp</span>' : '') + ' &middot; ' + ago(o.created_at) + '</p>' +
    '<h1>' + (/^[0-9]+$/.test(qty) ? '<small>' + qty + ' &times;</small> ' : '') + esc(whatOf(o)) + '</h1>' +
    '<p class="owho">for <a href="#/customer/' + o.customer_id + '">' + esc(who) + '</a>' + (also ? ' &middot; ' + esc(also) : '') + '</p></div>' +
    '<div class="oacts">' + waBtn(o, waKind(o), WA_LABEL[waKind(o)]) + (waKind(o) !== 'update' ? waBtn(o, 'update', 'Message') : '') +
    '<details class="omore"><summary>More</summary><div>' +
    '<button onclick="moveOrderSide(' + o.id + ',\'' + (dev ? 'print' : 'dev') + '\')">' + (dev ? 'Move to 3D printing' : 'Move to Web &amp; app dev') + '</button>' +
    '<button class="danger" onclick="deleteOrder(' + o.id + ',\'' + esc(o.ref) + '\')">Delete order</button></div></details></div></div>';
  h += stageTrack(o);

  var due = dueLabel(o.due_date);
  var closed = ['delivered', 'paid', 'closed', 'lost', 'ready'].indexOf(o.status) !== -1;
  // Today, Tomorrow and "2 days late" are the headline; a plain future date gets "in N days" under it.
  var dueDate = o.due_date ? new Date(o.due_date + 'T12:00:00') : null;
  var dueIn = dueDate ? Math.round((dueDate - new Date(dayOffset(0) + 'T12:00:00')) / 86400000) : 0;
  var plainDay = dueIn <= 1;
  var dueShort = dueDate ? dueDate.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '';
  var dueLong = dueDate ? dueDate.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  var q = (d.quotes || [])[0];
  var price = o.price_cents || (q && q.total_cents) || 0;
  var paid = o.payment === 'full' || o.status === 'paid';
  var left = !price || paid ? 0 : o.payment === 'half' ? price - Math.round(price / 2) : price;
  h += '<div class="otiles">' +
    '<button class="otile ' + (o.due_date ? (closed ? '' : due.cls) : 'none') + '" onclick="jumpTo(\'secdue\')"><span>Due</span><b>' + esc(!o.due_date ? 'No date' : closed || !plainDay ? dueShort : due.text) + '</b>' +
    '<em>' + (!o.due_date ? 'Tap to set one' : closed ? dueLong : plainDay ? dueLong : 'In ' + dueIn + ' days') + '</em></button>' +
    '<button class="otile ' + (price ? '' : 'none') + '" onclick="jumpTo(\'secprice\')"><span>Price</span><b>' + (price ? money(price) : 'Not set') + '</b>' +
    '<em>' + (o.price_cents ? 'Agreed price' : q ? 'From the quote' : 'Tap to set one') + '</em></button>' +
    '<button class="otile ' + (paid ? 'ok' : o.payment === 'half' ? 'warn' : price ? '' : 'none') + '" onclick="jumpTo(\'secdue\')"><span>Payment</span><b>' + (paid ? 'Paid' : o.payment === 'half' ? 'Half paid' : 'Not paid') + '</b>' +
    '<em>' + (paid ? 'In full' : left ? money(left) + ' still to come' : 'No price yet') + '</em></button>' +
    (dev ? '' : '<button class="otile none" id="tileplan" onclick="jumpTo(\'planbody\')"><span>Printing</span><b>Not planned</b><em>Tap to plan it</em></button>') +
    '</div></div>';
  return h;
}
// The quote lines and the note are only on screen until saved. Anything that
// redraws this order (a date, a payment, new files) must not wipe them.
function snapshotDraft() {
  var rows = [];
  document.querySelectorAll('#lines tbody tr').forEach(function (r) {
    var d = r.querySelector('.d'), q = r.querySelector('.q'), u = r.querySelector('.u');
    if (d && (d.value || (u && u.value))) rows.push({ d: d.value, q: q ? q.value : '1', u: u ? u.value : '' });
  });
  var ob = document.getElementById('qob'), note = document.getElementById('note');
  return { rows: rows, ob: ob ? ob.checked : null, note: note ? note.value : '' };
}
function orderDetail(id) {
  var draft = current && current.order && current.order.id === id && document.getElementById('lines') ? snapshotDraft() : null;
  api('/orders/' + id).then(function (d) {
    current = d;
    var o = d.order;
    var html = orderHero(o, d) + '<div class="grid2"><div>';

    html += '<div class="card"><h2 style="margin-top:0">The request</h2><dl class="kv">';
    if (o.mode === 'dev') {
      html += '<dt>Project</dt><dd>' + esc(o.project_type || '-') + '</dd>' +
        '<dt>Timeline</dt><dd>' + esc(o.timeline || '-') + '</dd>';
    } else {
      html += '<dt>Material</dt><dd>' + esc(o.material || '-') + '</dd>' +
        '<dt>Quantity</dt><dd>' + esc(o.quantity || '-') + '</dd>' +
        '<dt>Colour</dt><dd>' + esc(o.colour || '-') + '</dd>';
    }
    html += '<dt>Notes</dt><dd>' + esc(o.notes || '-') + '</dd></dl>';

    html += '<h2>Files</h2>';
    if (d.files.length) {
      var ppg = d.per_gram || 0.22, gTotal = 0, gCount = 0, gWait = 0;
      html += '<div class="scroll"><table>';
      d.files.forEach(function (f) {
        var model = /\.(stl|obj|3mf|step|stp)$/i.test(f.filename), w = '';
        if (model && f.weigh_status === 'done' && f.grams) {
          gTotal += f.grams; gCount++;
          w = '<b>' + Math.round(f.grams) + ' g</b> &middot; min ' + CUR + ' ' + (f.grams * ppg).toFixed(2);
        } else if (model && f.weigh_status === 'failed') {
          w = '<span class="muted" title="' + esc(f.weigh_note || '') + '">could not weigh</span>';
        } else if (model) {
          gWait++; w = '<span class="muted">weighing&hellip;</span>';
        }
        html += '<tr><td><a class="linkish" href="/api/admin/files/' + f.id + '">' + esc(f.filename) + '</a></td>' +
          '<td class="right">' + w + '</td>' +
          '<td class="right muted">' + (f.bytes > 1048576 ? (f.bytes / 1048576).toFixed(1) + ' MB' : Math.round(f.bytes / 1024) + ' KB') + '</td></tr>';
      });
      html += '</table></div>';
      if (gCount) {
        html += '<p style="margin:8px 0 0"><b>Baseline: ' + Math.round(gTotal) + ' g &rarr; minimum ' + CUR + ' ' + (gTotal * ppg).toFixed(2) + '</b>' +
          ' <span class="muted">(' + ppg + ' per gram, one of each file' + (gWait ? ', ' + gWait + ' still weighing' : '') + ')</span></p>';
      }
    } else {
      html += '<p class="muted">No files uploaded with this request.</p>';
    }
    html += '<label class="linkish" style="display:inline-block;margin-top:8px;cursor:pointer">+ Add files' +
      '<input type="file" multiple style="display:none" onchange="addFiles(' + o.id + ', this)"></label>';
    html += '<h2 id="secprice">Agreed price</h2><div class="bar">' +
      '<input id="oprice" inputmode="decimal" placeholder="' + CUR + ' e.g. 50" value="' + (o.price_cents ? (o.price_cents / 100).toFixed(2) : '') + '" style="max-width:160px">' +
      '<button onclick="savePrice(' + o.id + ')">Save price</button>' +
      (o.price_cents ? '<span class="muted">' + payLine(o) + '</span>' : '<span class="muted">No quote needed for a simple deal</span>') + '</div>';
    html += '<h2 id="secdue">Due date &amp; payment</h2><div class="bar">' +
      '<input type="date" value="' + esc(o.due_date || '') + '" onchange="setDue(' + o.id + ', this.value)" style="max-width:180px">' +
      '<span class="muted">' + esc(dueLabel(o.due_date).text) + '</span></div><div class="bar">' +
      '<button class="' + (o.payment === 'half' ? 'primary' : '') + '" onclick="payState(' + o.id + ',\'' + (o.payment === 'half' ? '' : 'half') + '\')">Paid half</button>' +
      '<button class="' + (o.payment === 'full' ? 'primary' : '') + '" onclick="payState(' + o.id + ',\'' + (o.payment === 'full' ? '' : 'full') + '\')">Paid in full</button></div>';
    // Close the request card here. Left open, it swallowed the quotes and
    // the closing tag meant for the left column, so the customer, status and
    // history cards all fell into the left column and the right one sat empty.
    html += '</div>';

    if (o.mode !== 'dev') html += '<div class="card" style="margin-top:16px"><h2 style="margin-top:0">Print plan</h2><div id="planbody"><p class="muted">Loading&hellip;</p></div></div>';

    html += invoiceCard(o, d);

    html += '<h2>Quotes</h2>';
    if (d.quotes.length) {
      d.quotes.forEach(function (qt) {
        var qlines = (d.lines || []).filter(function (l) { return l.quote_id === qt.id; });
        html += '<div class="card" style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;align-items:center">' +
          '<b style="font-size:19px">' + money(qt.total_cents) + '</b> ' + pill(qt.status) + '</div>';
        if (qlines.length) {
          html += '<div class="scroll"><table style="margin-top:10px">';
          qlines.forEach(function (l) {
            html += '<tr><td>' + l.qty + ' &times; ' + esc(l.description) + '</td><td class="right">' + money(l.line_cents) + '</td></tr>';
          });
          html += '</table></div>';
        }
        // Showing the split matters now that OB is on some quotes and not
        // others: at a glance he can see which kind of quote this was.
        html += '<div class="qsum" style="margin-top:10px">' +
          '<div class="qrow"><span>Subtotal</span><b>' + money(qt.subtotal_cents) + '</b></div>' +
          '<div class="qrow"><span>OB</span><b>' + (qt.tax_cents ? money(qt.tax_cents) : 'not charged') + '</b></div>' +
          '<div class="qrow total"><span>Total</span><b>' + money(qt.total_cents) + '</b></div></div>';
        if (qt.sentoo_url) {
          html += '<div class="bar" style="margin-top:10px;margin-bottom:0">' +
            '<a class="linkish" href="' + esc(qt.sentoo_url) + '" target="_blank" rel="noopener">Open pay link</a>' +
            '<button class="ghost small" onclick="copyValue(this,\'' + esc(qt.sentoo_url) + '\')">Copy link</button>' +
            (qt.sentoo_status === 'mock' ? '<span class="muted">sandbox, not real money</span>' : '') + '</div>';
        }
        if (qt.paid_at) {
          html += '<div class="muted" style="margin-top:6px;color:var(--ok)">Paid ' + ago(qt.paid_at) + '</div>';
        }
        html += '<div class="bar" style="margin-top:12px">';
        if (qt.status !== 'paid') {
          html += hasEmail(o.customer_email)
            ? '<button class="primary" onclick="sendQuote(' + qt.id + ',' + o.id + ')">' +
              (qt.status === 'sent' ? 'Send again' : 'Send to customer') + '</button>'
            : '<button class="primary" disabled title="This customer has no email address">Send to customer</button>';
          if (qt.sentoo_uid) html += '<button onclick="checkPayment(' + qt.id + ',' + o.id + ')">Check payment</button>';
          html += '<button onclick="markPaid(' + qt.id + ',' + o.id + ')">Mark paid by hand</button>';
        }
        html += '</div>';
        if (qt.qbo_estimate_no || qt.qbo_invoice_no) {
          html += '<div class="muted">QuickBooks: quotation ' + esc(qt.qbo_estimate_no || '-') +
            (qt.qbo_invoice_no ? ', invoice ' + esc(qt.qbo_invoice_no) + (qt.qbo_invoice_paid ? ' (paid)' : ' (not paid yet)') : '') + '</div>';
        }
        if (qt.qbo_error) {
          html += '<div class="muted" style="color:var(--warn)">QuickBooks did not accept this one: ' +
            esc(qt.qbo_error) + '</div>';
        }
        if (d.gmail === false && hasEmail(o.customer_email)) {
          html += '<div class="muted">Email is not connected yet, so Send will hand you the payment link instead.</div>';
        }
        html += '</div>';
      });
    }
    PRICES = d.prices || [];
    TAX_PCT = d.taxPct || 0;
    var foldQuote = (o.price_cents || d.quotes.length) && !(draft && draft.rows.length);
    html += '<details class="card qfold"' + (foldQuote ? '' : ' open') + '><summary>' + (d.quotes.length ? 'Build another quote' : 'Build a quote') + '</summary>' +
      '<table class="lines" id="lines"><thead><tr><th>Item</th><th style="width:78px">Qty</th>' +
      '<th style="width:110px">Price each</th><th style="width:90px;text-align:right">Line</th><th style="width:48px"></th>' +
      '</tr></thead><tbody></tbody></table>' +
      '<div class="bar" style="margin-top:10px"><button onclick="addLine()">Add line</button></div>' +
      (TAX_PCT
        ? '<label class="obline"><input type="checkbox" id="qob" checked onchange="recalc()"> ' +
          'Charge OB ' + TAX_PCT + '%<span class="muted"> (untick it for a private customer you do not bill tax to)</span></label>'
        : '') +
      '<div id="qsum" class="qsum"></div>' +
      '<div class="bar" style="margin-top:14px">' +
      '<button class="primary" onclick="saveQuote(' + o.id + ')">Create quote and payment link</button></div></details>';

    html += '</div><div>';
    html += '<div class="card"><h2 style="margin-top:0">Customer</h2><dl class="kv">' +
      '<dt>Name</dt><dd><a class="linkish" href="#/customer/' + o.customer_id + '">' + esc(o.customer_name) + '</a></dd>' +
      (o.customer_company && String(o.customer_company).toLowerCase() !== String(o.customer_name || '').toLowerCase() ? '<dt>Company</dt><dd>' + esc(o.customer_company) + '</dd>' : '') +
      '<dt>Email</dt><dd>' + (hasEmail(o.customer_email)
        ? '<a class="linkish" href="mailto:' + esc(o.customer_email) + '">' + esc(o.customer_email) + '</a>'
        : '<span class="muted">no email</span>') + '</dd>' +
      '<dt>Phone</dt><dd>' + (o.customer_phone
        ? '<a class="linkish" href="https://wa.me/' + esc(String(o.customer_phone).replace(/[^0-9]/g, '')) + '">' + esc(o.customer_phone) + '</a>'
        : '-') + '</dd></dl>';
    // Which card in his real books this order will land on. Left to itself the
    // matching is good but not psychic, so he can pin it by hand.
    html += '<div class="picked" id="qbolink"></div>';
    if (d.history.length) {
      html += '<p class="muted" style="margin-bottom:4px;margin-top:12px">Earlier orders</p>';
      d.history.forEach(function (h) {
        html += '<div class="muted"><a class="linkish" href="#/order/' + h.id + '">' + esc(h.ref) + '</a> ' + esc(STAGE[h.status] || h.status) + '</div>';
      });
    }
    html += '</div>';

    html += '<div class="card" style="margin-top:18px"><h2 style="margin-top:0">Books &amp; notes</h2>' + booksLine(o, d.quotes || []);
    html += '<div>';
    html += '</div><textarea id="note" placeholder="Add a note for yourself"></textarea>' +
      '<div class="bar" style="margin-top:8px"><button onclick="addNote(' + o.id + ')">Save note</button></div></div>';

    html += '<div class="card" style="margin-top:18px"><h2 style="margin-top:0">History</h2><ul class="timeline">';
    d.events.forEach(function (e) {
      html += '<li><b>' + esc(e.kind) + '</b> ' + esc(e.detail || '') + ' <span class="muted">' + ago(e.created_at) + '</span></li>';
    });
    html += '</ul></div></div></div>';

    view.innerHTML = html;
    if (o.mode !== 'dev') loadPlan(o.id);
    if (draft && draft.rows.length) {
      draft.rows.forEach(function (r) {
        addLine();
        var row = document.querySelector('#lines tbody tr:last-child');
        row.querySelector('.d').value = r.d; row.querySelector('.q').value = r.q; row.querySelector('.u').value = r.u;
      });
      if (draft.ob !== null && document.getElementById('qob')) document.getElementById('qob').checked = draft.ob;
      recalc();
    } else {
      addLine();
    }
    if (draft && draft.note && document.getElementById('note')) document.getElementById('note').value = draft.note;
    showQboLink(o);
  }).catch(showError);
}

// ------------------------------------------------------------ print planner
// Quantity, pieces per plate and time per plate in; which printer gets which
// plate, when to swap beds and when it is all done out. The maths lives on
// the server (planner.js) so chat and this page always agree.
var planSel = null, planExtra = 0, planList = [];
function ptime(iso) {
  var d = new Date(Date.parse(iso) - 4 * 3600000);
  var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var hm = ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2);
  return days[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + hm;
}
function planPath(id) { return id ? '/orders/' + id + '/plan' : '/plan'; }
function pdur(mins) {
  var d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
  if (d) return d + (d === 1 ? ' day ' : ' days ') + h + ' h';
  return h ? h + ' h ' + (m ? m + ' min' : '') : m + ' min';
}
function calcPage() {
  current = null;
  view.innerHTML = '<div class="head"><div><h1>Time calculator</h1><p class="sub">How long will it take? Type the pieces, how many fit on one plate and the time for one plate. Nothing is saved here.</p></div></div>' +
    '<div class="card" style="max-width:760px"><div id="planbody"><p class="muted">Loading&hellip;</p></div></div>';
  loadPlan(0);
}
function loadPlan(id) {
  api(planPath(id)).then(function (d) { planSel = null; planExtra = 0; drawPlan(id, d); }).catch(function (e) {
    var box = document.getElementById('planbody');
    if (box) box.innerHTML = '<p class="muted">' + esc(e.message) + '</p>';
  });
}
function planCountNow() {
  var n = 0;
  for (var k in planSel) if (planSel[k]) n++;
  return n;
}
function planCountShow() {
  var el = document.getElementById('pcount'), note = document.getElementById('pextra');
  if (el) el.value = planCountNow() + planExtra;
  if (note) note.textContent = planExtra ? '+ ' + planExtra + (planExtra === 1 ? ' printer' : ' printers') + ' you do not have yet' : '';
}
// Typing a number picks that many printers: the ones with an AMS first. On the
// calculator the number may go past what he owns, to see what more would do.
function planCount(el, max) {
  var n = Math.max(1, Math.min(max, Math.round(Number(el.value)) || 1));
  var order = planList.filter(function (p) { return p.ams; }).concat(planList.filter(function (p) { return !p.ams; }));
  order.forEach(function (p, i) { planSel[p.name] = i < n; });
  planExtra = Math.max(0, n - order.length);
  document.querySelectorAll('.pchips button').forEach(function (b) { b.className = planSel[b.getAttribute('data-n')] ? 'primary' : ''; });
  planCountShow();
}
function planToggle(btn) {
  var on = btn.className !== 'primary';
  btn.className = on ? 'primary' : '';
  planSel[btn.getAttribute('data-n')] = on;
  planCountShow();
}
function drawPlan(id, d) {
  var box = document.getElementById('planbody');
  if (!box || (id ? !current || !current.order || current.order.id !== id : location.hash.indexOf('#/calc') !== 0)) return;
  var inp = d.inputs || {}, pl = d.plan;
  planList = d.printers;
  if (!planSel) {
    planSel = {};
    d.printers.forEach(function (p) { planSel[p.name] = inp.printers ? inp.printers.indexOf(p.name) !== -1 : true; });
  }
  var mins = inp.plateMinutes || 0;
  var grams = inp.gramsEach || d.weighed || '';
  var html = '<div class="pform">' +
    '<div><label>Pieces</label><input id="pqty" type="number" min="1" value="' + esc(inp.qty || d.qty || '') + '"></div>' +
    '<div><label>Fit on one plate</label><input id="pper" type="number" min="1" value="' + esc(inp.perPlate || '') + '" placeholder="e.g. 17"></div>' +
    '<div><label>Time for one plate</label><div class="ptime"><input id="ph" type="number" min="0" value="' + (mins ? Math.floor(mins / 60) : '') + '" placeholder="1"><span>h</span>' +
    '<input id="pm" type="number" min="0" max="59" value="' + (mins ? mins % 60 : '') + '" placeholder="35"><span>min</span></div></div>' +
    '<div><label>Grams each</label><input id="pg" type="number" min="0" step="0.1" placeholder="g" value="' + esc(grams) + '"></div>' +
    '<div><label>Printers</label><input id="pcount" type="number" min="1" max="' + (id ? d.printers.length : 50) + '" value="' + (planCountNow() + planExtra) + '" onchange="planCount(this, ' + (id ? d.printers.length : 50) + ')"></div></div>' +
    '<div class="pchips">';
  d.printers.forEach(function (p) {
    html += '<button type="button" data-n="' + esc(p.name) + '" class="' + (planSel[p.name] ? 'primary' : '') + '" onclick="planToggle(this)">' +
      esc(p.name) + (p.ams ? '' : ' <small>no AMS</small>') + '</button>';
  });
  html += '<span class="muted" id="pextra" style="align-self:center">' + (planExtra ? '+ ' + planExtra + (planExtra === 1 ? ' printer' : ' printers') + ' you do not have yet' : '') + '</span>';
  html += '</div><div class="bar"><label class="muted" style="cursor:pointer"><input type="checkbox" id="pnight"' + (inp.nights ? ' checked' : '') + '> I swap plates through the night too</label></div>' +
    '<div class="bar" style="margin-bottom:0"><button class="primary" onclick="runPlan(' + id + ', false)">' + (!id ? 'Calculate' : pl ? 'Plan again from now' : 'Plan it') + '</button>' +
    (pl ? (id ? '<button onclick="runPlan(' + id + ', true)">Clear plan</button>' : '') : '<span class="muted">Slice one full plate in Bambu Studio to get the time.</span>') + '</div>';
  if (pl) {
    var v = d.verdict || { state: 'nodate', text: '' };
    html += '<div class="pdone ' + v.state + '"><span class="muted">All ' + pl.qty + ' pieces done in about</span><b>' + pdur(pl.elapsedMinutes) + '</b>' +
      '<span class="pwhen">Ready ' + ptime(pl.finish) + ', if you start ' + ptime(pl.start) + '</span>' +
      (id ? '<em>' + esc(v.text) + '</em> ' : '') + '<span class="muted">' + pl.plates + (pl.plates === 1 ? ' plate' : ' plates') + ' on ' + pl.printers.length +
      (pl.printers.length === 1 ? ' printer' : ' printers') + ', ' + pl.printerHours + ' hours of printing in total' +
      (pl.grams ? ', about ' + pl.grams + ' g of filament' : '') + '</span></div>';
    if (pl.waitsForMorning) html += '<p class="muted">Some plates wait for 07:00, because nobody clears the beds between 23:00 and 07:00. Tick the night box if you will.</p>';
    var s = d.stock || {};
    if (s.state === 'checked') {
      s.lines.forEach(function (l) {
        html += '<p class="pstock ' + (l.short ? 'short' : 'fine') + '">' + (l.short ? '&#9888; ' : '&#10003; ') + esc(l.name) + ': need ' + l.need + ' ' + esc(l.unit) +
          ', in stock ' + l.have + ' ' + esc(l.unit) + (l.short ? ', <b>' + l.short + ' ' + esc(l.unit) + ' short</b>' : '') + '</p>';
      });
    } else if (s.state === 'nopicks') {
      html += '<p class="pstock muted">Pick the filament on this job in the Stock Room and the stock check shows up here.</p>';
    } else if (s.state === 'nojob') {
      html += '<p class="pstock muted">The stock check starts once the order is accepted and has a Stock Room job.</p>';
    }
    html += '<h2>What to do, and when</h2><ul class="psteps">';
    pl.steps.forEach(function (st, i) {
      html += '<li><time>' + ptime(st.at) + '</time><span>' + (i === 0 ? 'Start ' : 'Clear the bed and start ') + '<b>' + esc(st.printers.join(', ')) + '</b>' +
        ' <span class="muted">(' + st.pieces + ' pieces)</span></span></li>';
    });
    html += '<li><time>' + ptime(pl.finish) + '</time><span><b>Last plate done.</b> Rings on, count, pack.</span></li></ul>';
    html += '<h2>The printers, left to right</h2>' + planGantt(pl);
    if (pl.idle.length) html += '<p class="muted" style="margin:8px 0 0">Not needed for this job: ' + esc(pl.idle.join(', ')) + '.</p>';
  }
  box.innerHTML = html;
  var tile = document.getElementById('tileplan');
  if (tile && id) {
    var tv = (d.verdict || {}).state;
    tile.className = 'otile ' + (pl ? (tv === 'late' ? 'late' : tv === 'tight' ? 'tight' : 'ok') : 'none');
    tile.innerHTML = '<span>' + (pl ? 'Printed by' : 'Printing') + '</span><b>' + (pl ? ptime(pl.finish).replace(/ \d+ \w+ /, ' ') : 'Not planned') + '</b><em>' +
      (pl ? pl.plates + (pl.plates === 1 ? ' plate' : ' plates') + ' on ' + pl.printers.length + (pl.printers.length === 1 ? ' printer' : ' printers') : 'Tap to plan it') + '</em>';
  }
}
// One lane per printer. Each block is a plate, striped stretches are the
// quiet hours when nobody clears a bed, the white line is now.
function planGantt(pl) {
  var t0 = Date.parse(pl.start), t1 = Date.parse(pl.finish), span = Math.max(60000, t1 - t0), now = Date.now();
  var pct = function (t) { return Math.max(0, Math.min(100, (t - t0) / span * 100)); };
  var hours = span / 3600000, narrow = window.innerWidth < 900;
  var step = hours <= (narrow ? 3 : 5) ? 1 : hours <= (narrow ? 6 : 10) ? 2 : hours <= (narrow ? 14 : 26) ? 4 : hours <= 60 ? 12 : hours <= 150 ? 24 : 72;
  var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var lab = function (t) {
    var d = new Date(t - 4 * 3600000), hm = ('0' + d.getUTCHours()).slice(-2) + ':00';
    return step >= 24 ? days[d.getUTCDay()] + ' ' + d.getUTCDate() : step >= 12 || hours > 20 ? days[d.getUTCDay()] + ' ' + hm : hm;
  };
  var axis = '', H = 3600000, first = Math.ceil((t0 - 4 * H) / (step * H)) * step * H + 4 * H;
  for (var t = first; t < t1; t += step * H) if (pct(t) > (narrow ? 20 : 12) && pct(t) < 92) axis += '<i style="left:' + pct(t).toFixed(2) + '%">' + lab(t) + '</i>';
  var nights = '', day = Math.floor((t0 - 4 * H) / (24 * H)) * 24 * H + 4 * H;
  for (var n = day - 24 * H; n < t1; n += 24 * H) {
    var a = n + 23 * H, b = n + 31 * H;
    if (b > t0 && a < t1) nights += '<s style="left:' + pct(a).toFixed(2) + '%;width:' + (pct(b) - pct(a)).toFixed(2) + '%"></s>';
  }
  var nowLine = now > t0 && now < t1 ? '<span class="gnow" style="left:' + pct(now).toFixed(2) + '%"></span>' : '';
  var html = '<div class="gantt"><div class="grow"><span></span><div class="gbar gaxis"><i style="left:0">' + lab(t0).replace(':00', ':' + ('0' + new Date(t0).getUTCMinutes()).slice(-2)) + '</i>' + axis + '</div><span></span></div>';
  pl.printers.forEach(function (p) {
    var blocks = '';
    pl.schedule.forEach(function (x) {
      if (x.printer !== p.name) return;
      var s0 = Date.parse(x.start), e0 = Date.parse(x.end), w = pct(e0) - pct(s0);
      blocks += '<u class="' + (e0 <= now ? 'done' : s0 <= now ? 'run' : '') + '" style="left:' + pct(s0).toFixed(2) + '%;width:' + w.toFixed(2) + '%" title="Plate ' + x.n + ': ' + x.pieces + ' pieces, ' + ptime(x.start) + ' to ' + ptime(x.end) + '">' + (w > 5 ? x.pieces : '') + '</u>';
    });
    html += '<div class="grow"><b>' + esc(p.name) + '<small>' + p.plates + (p.plates === 1 ? ' plate' : ' plates') + ', ' + p.pieces + ' pcs</small></b><div class="gbar">' + nights + blocks + nowLine + '</div>' +
      '<span>' + ptime(p.done).replace(/ \d+ \w+ /, ' ') + '</span></div>';
  });
  return html + '</div><p class="glegend"><span><i></i>One plate, with its pieces</span>' + (nights ? '<span><i class="n"></i>Night, beds wait</span>' : '') + (nowLine ? '<span>White line: now</span>' : '') + '</p>';
}
function runPlan(id, clear) {
  var body;
  if (clear) body = { clear: true };
  else {
    var names = [];
    for (var n in planSel) if (planSel[n]) names.push(n);
    if (!names.length) { alert('Pick at least one printer.'); return; }
    body = {
      qty: document.getElementById('pqty').value, per_plate: document.getElementById('pper').value,
      plate_minutes: (Number(document.getElementById('ph').value) || 0) * 60 + (Number(document.getElementById('pm').value) || 0),
      grams_each: document.getElementById('pg').value, nights: document.getElementById('pnight').checked, printers: names, extra_printers: id ? 0 : planExtra
    };
  }
  api(planPath(id), { method: 'POST', body: JSON.stringify(body) })
    .then(function (d) { if (clear) planSel = null; drawPlan(id, d); }).catch(function (e) { alert(e.message); });
}

function showQboLink(o) {
  var box = document.getElementById('qbolink');
  if (!box) return;
  var pinned = o.customer_qbo_id;
  box.innerHTML = (pinned
    ? 'QuickBooks customer <b>#' + esc(pinned) + '</b>. '
    : 'QuickBooks customer is matched on email, then name, when the quote is made. ') +
    '<button class="ghost small" onclick="pickQboCustomer(' + o.customer_id + ',\'' +
    esc(String(o.customer_name).replace(/'/g, '')) + '\')">' + (pinned ? 'Change' : 'Pin one') + '</button>';
}

// Searches his real QuickBooks and pins the chosen card to this customer, so
// Papagayo the hotel and Papagayo the second card he made by accident stop
// being two histories.
function pickQboCustomer(customerId, suggested) {
  var term = prompt('Search your QuickBooks customers', suggested || '');
  if (term === null) return;
  api('/qbo/customers?q=' + encodeURIComponent(term)).then(function (r) {
    var list = r.customers || [];
    if (!list.length) { alert('Nothing in QuickBooks matches that.'); return; }
    var msg = 'Which one?\n\n';
    list.forEach(function (c, i) { msg += (i + 1) + '. ' + c.name + (c.email ? '  (' + c.email + ')' : '') + '\n'; });
    msg += '\nType a number, or 0 to unpin.';
    var pick = prompt(msg, '1');
    if (pick === null) return;
    var n = Number(pick);
    var chosen = n === 0 ? '' : (list[n - 1] && list[n - 1].id);
    if (n !== 0 && !chosen) { alert('That was not one of the numbers.'); return; }
    api('/customers/' + customerId + '/qbo', { method: 'POST', body: JSON.stringify({ qbo_customer_id: chosen }) })
      .then(function () { route(); })
      .catch(function (e) { alert(e.message); });
  }).catch(function (e) { alert(e.message); });
}

function copyValue(btn, text) {
  navigator.clipboard.writeText(text).then(function () {
    var was = btn.textContent;
    btn.textContent = 'Copied';
    setTimeout(function () { btn.textContent = was; }, 1400);
  }, function () { prompt('Copy this', text); });
}

function moveOrderSide(id, mode) {
  api('/orders/' + id, { method: 'POST', body: JSON.stringify({ mode: mode }) })
    .then(function () {
      return orderDetail(id);
    }).catch(showError);
}
function deleteOrder(id, ref) {
  if (!confirm('Delete ' + ref + ' for good? Its quotes, files and history go with it.\n\n' +
    'Anything already in QuickBooks stays there, this only clears the back office.')) return;
  fetch('/api/admin/orders/' + id, { method: 'DELETE' }).then(function (r) {
    if (!r.ok) return r.json().then(function (j) { throw new Error(j.error || 'Could not delete it'); });
    location.hash = '#/orders';
  }).catch(function (e) { alert(e.message); });
}

var PRICES = [];
var TAX_PCT = 0;

function addLine() {
  var t = document.querySelector('#lines tbody');
  if (!t) return;
  var row = t.insertRow(-1);
  var opts = '<option value="">From the price list...</option>';
  PRICES.forEach(function (p, i) {
    opts += '<option value="' + i + '">' + esc(p.name) + (p.unit_cents ? ' (' + money(p.unit_cents) + ')' : '') + '</option>';
  });
  row.innerHTML =
    '<td>' + (PRICES.length ? '<select class="pick" onchange="fillLine(this)">' + opts + '</select>' : '') +
      '<input type="text" class="d" placeholder="What are we making" oninput="recalc()"></td>' +
    '<td><input type="number" class="q" value="1" min="0" step="1" oninput="recalc()"></td>' +
    '<td><input type="number" class="u" placeholder="' + CUR + '" min="0" step="0.01" oninput="recalc()"></td>' +
    '<td class="lt" style="text-align:right">-</td>' +
    '<td><button class="ghost" title="Remove this line" onclick="this.closest(\'tr\').remove();recalc()">&times;</button></td>';
  recalc();
}

// Picking from the price list fills in the name and the price, and both stay
// editable afterwards. The list is a starting point, not a straitjacket.
function fillLine(sel) {
  var p = PRICES[Number(sel.value)];
  if (!p) return;
  var row = sel.closest('tr');
  row.querySelector('.d').value = p.name;
  if (p.unit_cents) row.querySelector('.u').value = (p.unit_cents / 100).toFixed(2);
  recalc();
}

// includeUnnamed is what the running total uses, so typing a price shows a
// number straight away instead of silently counting for nothing. Saving still
// insists on a name, because that is what the customer reads on the quote.
function readLines(includeUnnamed) {
  var rows = document.querySelectorAll('#lines tbody tr');
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var d = rows[i].querySelector('.d').value.trim();
    var q = parseFloat(rows[i].querySelector('.q').value || '0');
    var raw = rows[i].querySelector('.u').value;
    var u = Math.round((parseFloat(raw || '0') || 0) * 100);
    var priced = raw !== '' && q > 0;
    if ((d || includeUnnamed) && priced) out.push({ description: d, qty: q, unit_cents: u, unnamed: !d, row: rows[i] });
  }
  return out;
}

function recalc() {
  var rows = document.querySelectorAll('#lines tbody tr');
  var all = readLines(true);
  var subtotal = 0, unnamed = 0;
  for (var i = 0; i < rows.length; i++) {
    var hit = null;
    for (var j = 0; j < all.length; j++) if (all[j].row === rows[i]) hit = all[j];
    var cell = rows[i].querySelector('.lt');
    if (hit) {
      var line = Math.round(hit.qty * hit.unit_cents);
      subtotal += line;
      if (hit.unnamed) unnamed++;
      if (cell) cell.textContent = money(line);
    } else if (cell) {
      cell.textContent = '-';
    }
  }
  var ob = document.getElementById('qob');
  var pct = (ob && !ob.checked) ? 0 : TAX_PCT;
  var tax = Math.round((subtotal * pct) / 100);
  var el = document.getElementById('qsum');
  if (!el) return;
  var html = '';
  if (pct) {
    html += '<div class="qrow"><span>Subtotal</span><b>' + money(subtotal) + '</b></div>' +
      '<div class="qrow"><span>OB ' + pct + '%</span><b>' + money(tax) + '</b></div>';
  } else if (TAX_PCT) {
    html += '<div class="qrow"><span>Subtotal</span><b>' + money(subtotal) + '</b></div>' +
      '<div class="qrow"><span>OB</span><b>not charged</b></div>';
  }
  html += '<div class="qrow total"><span>Total</span><b>' + money(subtotal + tax) + '</b></div>';
  if (unnamed) {
    html += '<div class="qwarn">' + unnamed + ' line' + (unnamed > 1 ? 's have' : ' has') +
      ' a price but no name. It is counted above, but give it a name before you create the quote so the customer knows what they are paying for.</div>';
  }
  el.innerHTML = html;
}
function saveQuote(id) {
  var all = readLines(true);
  var lines = all.filter(function (l) { return !l.unnamed; })
    .map(function (l) { return { description: l.description, qty: l.qty, unit_cents: l.unit_cents }; });
  if (!lines.length) { alert('Add at least one line with a name and a price.'); return; }
  if (all.length !== lines.length) {
    if (!confirm('Some lines have a price but no name and will be left out. Create the quote anyway?')) return;
  }
  var ob = document.getElementById('qob');
  var charging = !ob || ob.checked;
  if (TAX_PCT && !charging &&
      !confirm('This quote goes out with no OB on it. Only do that for a customer you are not required to charge. Carry on?')) return;
  api('/orders/' + id + '/quote', { method: 'POST', body: JSON.stringify({ lines: lines, tax: charging }) })
    .then(function (r) {
      var msg = 'Quote created for ' + money(r.quote.total_cents) + '.';
      if (r.payment && r.payment.error) msg += ' Payment link failed: ' + r.payment.error;
      else if (r.payment && r.payment.mock) msg += ' Sandbox payment link created.';
      alert(msg);
      orderDetail(id);
    }).catch(function (e) { alert(e.message); });
}
function sendQuote(quoteId, orderId) {
  if (!confirm('Email this quote to the customer with the payment link?')) return;
  api('/quotes/' + quoteId + '/send', { method: 'POST' })
    .then(function (r) { alert('Sent. Payment link: ' + r.payUrl); orderDetail(orderId); })
    .catch(function (e) { alert(e.message); });
}
function checkPayment(quoteId, orderId) {
  api('/quotes/' + quoteId + '/check', { method: 'POST' })
    .then(function (r) { alert('Sentoo says: ' + r.status + (r.paid ? '. Marked paid.' : '')); orderDetail(orderId); })
    .catch(function (e) { alert(e.message); });
}
function markPaid(quoteId, orderId) {
  var how = prompt('How was it paid?', 'Paid in cash at the shop');
  if (how === null) return;
  api('/quotes/' + quoteId + '/paid', { method: 'POST', body: JSON.stringify({ how: how }) })
    .then(function () { orderDetail(orderId); }).catch(showError);
}
function payLine(o) {
  if (!o.price_cents) return '';
  if (o.payment === 'full') return 'Paid in full';
  if (o.payment === 'half') return 'Half paid, ' + money(o.price_cents - Math.round(o.price_cents / 2)) + ' still to pay';
  return money(o.price_cents) + ' to pay';
}
function savePrice(id) {
  api('/orders/' + id, { method: 'POST', body: JSON.stringify({ price: document.getElementById('oprice').value }) })
    .then(function () { orderDetail(id); }).catch(function (e) { alert(e.message); });
}
function payState(id, v) {
  api('/orders/' + id, { method: 'POST', body: JSON.stringify({ payment: v }) })
    .then(function () { orderDetail(id); }).catch(showError);
}
function setStatus(id, st) {
  api('/orders/' + id, { method: 'POST', body: JSON.stringify({ status: st }) })
    .then(function () { orderDetail(id); }).catch(showError);
}
function addNote(id) {
  var note = document.getElementById('note').value.trim();
  if (!note) return;
  api('/orders/' + id, { method: 'POST', body: JSON.stringify({ note: note }) })
    .then(function () { orderDetail(id); }).catch(showError);
}

// ------------------------------------------------------------- customers
function customers() {
  return api('/customers').then(function (d) {
    var html = '<h1>Customers</h1><p class="sub">Everyone who has ever asked for something.</p>';
    if (!d.customers.length) {
      view.innerHTML = html + empty('No customers yet', 'The first website enquiry creates one.');
      return;
    }
    html += '<div class="scroll"><table><tr><th>Name</th><th>Email</th><th>Phone</th><th class="right">Orders</th><th>Last order</th><th style="width:40px"></th></tr>';
    d.customers.forEach(function (c) {
      html += '<tr class="row" onclick="location.hash=\'#/customer/' + c.id + '\'"><td><b>' + esc(c.name) + '</b>' +
        (c.company ? '<div class="co">' + esc(c.company) + '</div>' : '') + '</td><td>' +
        esc(shownEmail(c.email)) + '</td><td>' + esc(c.phone || '-') +
        '</td><td class="right">' + c.orders + '</td><td class="muted">' + (c.last_order ? ago(c.last_order) : '-') + '</td>' +
        '<td><button class="ghost" title="Delete this customer" onclick="event.stopPropagation();deleteCustomer(' + c.id + ')">&times;</button></td></tr>';
    });
    html += '</table></div>';
    view.innerHTML = html;
  }).catch(showError);
}

// One customer, everything they have ever ordered, and what they have paid.
// The old list was a dead end: their name was there and led nowhere.
function customerDetail(id) {
  api('/customers/' + id).then(function (d) {
    var c = d.customer;
    var html = '<h1>' + esc(c.name) + '</h1><p class="sub">Customer since ' + esc(String(c.created_at || '').slice(0, 10)) + '</p>';
    html += '<div class="grid2"><div><h2 style="margin-top:0">Orders</h2>';
    if (d.orders.length) {
      html += '<div class="scroll"><table><tr><th>Ref</th><th>Wants</th><th>Status</th><th>When</th></tr>';
      d.orders.forEach(function (o) {
        html += '<tr class="row" onclick="location.hash=\'#/order/' + o.id + '\'"><td><b>' + esc(o.ref) + '</b></td><td>' +
          esc((o.material || 'Print') + (o.quantity ? ' x' + o.quantity : '')) + '</td><td>' + pill(o.status) +
          '</td><td class="muted">' + ago(o.created_at) + '</td></tr>';
      });
      html += '</table></div>';
    } else {
      html += empty('Nothing ordered yet', '');
    }
    html += '</div><div><div class="card"><h2 style="margin-top:0">Details</h2><dl class="kv">' +
      '<dt>Email</dt><dd>' + (hasEmail(c.email)
        ? '<a class="linkish" href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a>'
        : '<span class="muted">no email</span>') + '</dd>' +
      '<dt>Phone</dt><dd>' + (c.phone
        ? '<a class="linkish" href="https://wa.me/' + esc(String(c.phone).replace(/[^0-9]/g, '')) + '">' + esc(c.phone) + '</a>'
        : '-') + '</dd>' +
      '<dt>Company</dt><dd>' + esc(c.company || '-') + '</dd>' +
      '<dt>Paid so far</dt><dd><b>' + money(d.paidCents) + '</b></dd></dl>' +
      '<div class="bar" style="margin:16px 0 0"><button class="danger" onclick="deleteCustomer(' + c.id + ')">Delete customer</button></div>' +
      '</div></div></div>';
    view.innerHTML = html;
  }).catch(showError);
}

// Looks the customer up first so the confirmation can say exactly what goes:
// how many orders, and a louder warning if any of them were actually paid.
function deleteCustomer(id) {
  api('/customers/' + id).then(function (d) {
    var c = d.customer, n = d.orders.length;
    var msg = 'Delete ' + c.name + ' for good?';
    if (n) msg += '\n\nTheir ' + n + (n === 1 ? ' order goes' : ' orders go') + ' too, with all quotes, files and history.';
    if (d.paidCents > 0) msg += '\n\nCareful: this customer has paid ' + money(d.paidCents) + '. That payment record disappears from the back office.';
    msg += '\n\nAnything already in QuickBooks stays there.';
    if (!confirm(msg)) return;
    return fetch('/api/admin/customers/' + id, { method: 'DELETE' }).then(function (r) {
      if (!r.ok) return r.json().then(function (j) { throw new Error(j.error || 'Could not delete them'); });
      // Back to the list without a hashchange, so the list renders once and
      // the confirmation banner lands on it instead of on the page just left.
      if (location.hash !== '#/customers') { history.pushState(null, '', '#/customers'); setNav('customers'); }
      return customers().then(function () { flashOnce(c.name + ' deleted.'); });
    });
  }).catch(function (e) { alert(e.message); });
}

// ---------------------------------------------------------------- prices
// Two tables, one screen: what the public Prices page is showing right now,
// and everything else. Flipping an item's website switch moves its row across
// straight away so the split always matches the switches, and nothing reaches
// the site until Save.
function priceRow(p) {
  return '<tr data-id="' + p.id + '"><td><input type="text" class="n" aria-label="Item" value="' + esc(p.name) + '"></td>' +
    '<td><input type="text" class="ds" aria-label="Description" placeholder="Description" value="' + esc(p.description || '') + '"></td>' +
    '<td><input type="number" class="u" aria-label="Price" step="0.01" min="0" value="' + (p.unit_cents === null ? '' : (p.unit_cents / 100).toFixed(2)) + '"></td>' +
    '<td data-l="Website"><label class="switch" title="Show this item and its price on the website">' +
      '<input type="checkbox" class="w" onchange="moveWebRow(this)"' + (p.web ? ' checked' : '') + '><span></span></label></td>' +
    '<td data-l="Quotes"><input type="checkbox" class="a" title="Offer this item in the quote builder"' + (p.active ? ' checked' : '') + '></td>' +
    '<td><button class="ghost" title="Remove this item" onclick="deletePrice(' + p.id + ',\'' +
    esc(String(p.name).replace(/'/g, '')) + '\')">&times;</button></td></tr>';
}
function priceTable(id, rows, emptyText) {
  return '<div class="scroll"><table class="pl" id="' + id + '"><tr><th>Item</th><th>Description</th>' +
    '<th style="width:130px">Price (' + CUR + ')</th><th style="width:90px">Website</th><th style="width:70px">Quotes</th><th style="width:40px"></th></tr>' +
    rows.map(priceRow).join('') +
    '<tr class="none"' + (rows.length ? ' hidden' : '') + '><td colspan="6" class="muted">' + emptyText + '</td></tr>' +
    '</table></div>';
}
function prices() {
  api('/prices').then(function (d) {
    var html = '<div class="head"><div><h1>Price list</h1>' +
      '<p class="sub">Switch an item on under Website and it shows with its price on a3dprinting.com/prices after you save. ' +
      'Quotes decides what the quote builder offers. An empty price shows as "on request".</p></div>' +
      '<button onclick="addPrice()">Add item</button></div>';
    if (!d.prices.length) {
      view.innerHTML = html + empty('No items yet', 'Add the things you quote over and over, so a quote is two taps.');
      return;
    }
    var on = d.prices.filter(function (p) { return p.web; });
    var off = d.prices.filter(function (p) { return !p.web; });
    html += '<h2>On the website <span class="muted" id="webcount">(' + on.length + ')</span></h2>' +
      priceTable('pl-web', on, 'Nothing is on the website yet. Switch an item on below and save.');
    html += '<h2>Not on the website <span class="muted" id="offcount">(' + off.length + ')</span></h2>' +
      priceTable('pl-off', off, 'Every item is on the website.');
    html += '<div class="bar savebar"><button class="primary" onclick="savePrices()">Save prices</button>' +
      '<span class="muted" id="plstate">Saved changes reach the website within a minute.</span></div>';
    view.innerHTML = html;
  }).catch(showError);
}
function moveWebRow(box) {
  var tr = box.closest('tr');
  var target = document.getElementById(box.checked ? 'pl-web' : 'pl-off');
  var tbody = target.tBodies[0] || target;
  var none = tbody.querySelector('tr.none');
  tbody.insertBefore(tr, none);
  ['pl-web', 'pl-off'].forEach(function (id) {
    var t = document.getElementById(id);
    var n = t.querySelectorAll('tr[data-id]').length;
    t.querySelector('tr.none').hidden = n > 0;
    document.getElementById(id === 'pl-web' ? 'webcount' : 'offcount').textContent = '(' + n + ')';
  });
  var st = document.getElementById('plstate');
  if (st) { st.textContent = 'Unsaved changes. Press Save prices to update the website.'; st.style.color = 'var(--warn)'; }
}
function savePrices() {
  var rows = document.querySelectorAll('table.pl tr[data-id]');
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var u = rows[i].querySelector('.u').value;
    out.push({
      id: Number(rows[i].getAttribute('data-id')),
      name: rows[i].querySelector('.n').value,
      description: rows[i].querySelector('.ds').value,
      unit_cents: u === '' ? null : Math.round(parseFloat(u) * 100),
      active: rows[i].querySelector('.a').checked,
      web: rows[i].querySelector('.w').checked,
    });
  }
  api('/prices', { method: 'POST', body: JSON.stringify({ prices: out }) })
    .then(function () {
      flashOnce('Price list saved. The website picks it up within a minute.');
      var st = document.getElementById('plstate');
      if (st) { st.textContent = 'Saved changes reach the website within a minute.'; st.style.color = ''; }
    }).catch(showError);
}
function addPrice() {
  var name = prompt('What is the item called?');
  if (name === null) return;
  if (!name.trim()) return;
  api('/prices/add', { method: 'POST', body: JSON.stringify({ name: name.trim() }) })
    .then(function () { prices(); }).catch(showError);
}
function deletePrice(id, name) {
  if (!confirm('Remove "' + name + '" from the price list? Quotes already made keep their lines.')) return;
  fetch('/api/admin/prices/' + id, { method: 'DELETE' }).then(function (r) {
    if (!r.ok) throw new Error('Could not remove it');
    prices();
  }).catch(function (e) { alert(e.message); });
}

// A quiet banner beats an alert box you have to dismiss on a phone.
function flashOnce(msg) {
  var el = document.createElement('div');
  el.className = 'flash ok';
  el.textContent = msg;
  view.insertBefore(el, view.firstChild);
  setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 2600);
}

// -------------------------------------------------------------- settings
function settings() {
  var flash = '';
  var q = location.hash.split('?')[1] || '';
  if (q.indexOf('connected=gmail') !== -1) flash = '<div class="flash ok">Gmail is connected. Send yourself a test below.</div>';
  if (q.indexOf('connected=quickbooks') !== -1) flash = '<div class="flash ok">QuickBooks is connected.</div>';
  var m = /error=([^&]*)/.exec(q);
  if (m) flash = '<div class="flash">' + esc(decodeURIComponent(m[1])) + '</div>';

  api('/me').then(function (me) {
    var g = me.gmail || {};
    var redirect = location.origin + '/api/admin/gmail/callback';
    var html = '<h1>Settings</h1><p class="sub">Connections the back office uses to do its job.</p>' + flash;

    var pin = me.pin || {};
    html += '<div class="card"><h2>Sign-in PIN</h2>';
    html += pin.configured
      ? '<p>Set. Each phone or computer stays signed in for 30 days. Changing the PIN signs every other device out.</p>'
      : '<p style="color:var(--warn)"><b>No PIN yet.</b> Set one now, then the Cloudflare login can be removed.</p>';
    html += '<div class="form"><label>' + (pin.configured ? 'New PIN' : 'PIN') + ' (4 to 12 digits)<input id="pin1" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="12" autocomplete="new-password"></label>' +
      '<label>Type it again<input id="pin2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="12" autocomplete="new-password"></label></div>' +
      '<p><button class="primary" onclick="savePin()">' + (pin.configured ? 'Change PIN' : 'Set PIN') + '</button> ' +
      (pin.viaPin ? '<button class="ghost" onclick="signOut()">Sign out of this device</button>' : '') + '</p>';
    html += '</div>';

    var pu = me.push || {};
    html += '<div class="card"><h2>Notifications</h2>' +
      '<p>' + (pu.devices ? pu.devices + ' device' + (pu.devices === 1 ? '' : 's') + ' get a notification for every new order.' : 'No device gets notifications yet.') + '</p>' +
      '<div id="pushbox"><p class="muted">Checking this device...</p></div></div>';
    setTimeout(function () { pushBox(pu.key); }, 0);

    var nt = (me.ntfy || {}).topic;
    html += '<div class="card"><h2>ntfy notifications (old)</h2>';
    if (nt) {
      html += '<p>On. Every new order pings your phone straight away.</p>' +
        '<ol class="steps">' +
        '<li>Install the free <b>ntfy</b> app (<a href="https://apps.apple.com/app/ntfy/id1625396347" target="_blank" rel="noopener">iPhone</a> or <a href="https://play.google.com/store/apps/details?id=io.heckel.ntfy" target="_blank" rel="noopener">Android</a>) and allow notifications.</li>' +
        '<li>Tap <b>+</b> and subscribe to this topic, exactly as written:<br><code class="copy" id="ntopic">' + esc(nt) + '</code> ' +
        '<button class="ghost small" onclick="copyText(\'ntopic\')">Copy</button></li>' +
        '<li>Press the test button. Your phone should buzz.</li>' +
        '</ol>' +
        '<p class="muted">Keep the topic private: anyone who knows it can read the alerts.</p>' +
        '<p><button class="primary" onclick="ntfyTest()">Send a test notification</button> ' +
        '<button class="ghost" onclick="ntfyOff()">Turn off</button></p>';
    } else {
      html += '<p class="muted">Off. Turn it on to get a phone notification for every new order, no email setup needed.</p>' +
        '<p><button class="primary" onclick="ntfySetup()">Turn on phone notifications</button></p>';
    }
    html += '</div>';

    html += '<div class="card"><h2>Email</h2>';
    if (g.connected) {
      html += '<p>Connected. Quotes go out from <b>' + esc(g.account || me.email) + '</b> and land in that Sent folder.</p>' +
        '<p><button class="primary" onclick="gmailTest()">Send me a test email</button> ' +
        '<button class="ghost" onclick="gmailDisconnect()">Disconnect</button></p>';
    } else {
      html += '<p class="muted">Not connected yet. Until it is, pressing Send on a quote saves the quote and hands you the payment link to paste yourself.</p>' +
        '<ol class="steps">' +
        '<li>Open <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Google Cloud credentials</a> and create an OAuth client of type <b>Web application</b>.</li>' +
        '<li>Add this exact redirect URI to it:<br><code class="copy" id="redir">' + esc(redirect) + '</code> ' +
        '<button class="ghost small" onclick="copyText(\'redir\')">Copy</button></li>' +
        '<li>Paste the client id and secret it gives you here, then press Connect.</li>' +
        '</ol>' +
        '<div class="form"><label>Client id<input id="gcid" placeholder="....apps.googleusercontent.com" autocomplete="off"></label>' +
        '<label>Client secret<input id="gcs" type="password" placeholder="GOCSPX-..." autocomplete="off"></label></div>' +
        '<p><button class="primary" onclick="gmailConnect()">Save and connect</button></p>';
      if (g.hasApp) html += '<p class="muted">A client id is already saved. <a href="/api/admin/gmail/start">Approve it with Google</a> if you did not finish last time.</p>';
    }
    html += '</div>';

    var qb = me.qbo || {};
    html += '<div class="card"><h2>Accounting</h2>';
    if (qb.needsReconnect) {
      html += '<p style="color:var(--warn)"><b>QuickBooks needs reconnecting.</b> The connection to ' +
        esc(qb.company || 'QuickBooks') + ' was revoked or has expired, so estimates and invoices are not being created.</p>' +
        '<p class="muted">Nothing has been lost. Reconnect and the quotes that failed can be sent again.</p>' +
        '<p><a href="/api/admin/qbo/start"><button class="primary">Reconnect QuickBooks</button></a> ' +
        '<button class="ghost" onclick="qboDisconnect()">Forget it instead</button></p>';
    } else if (qb.connected) {
      html += '<p>Connected to <b>' + esc(qb.company || 'QuickBooks') + '</b>' +
        (qb.currency ? ', books in ' + esc(qb.currency) : '') +
        (qb.sandbox ? ' <span style="color:var(--warn)">(sandbox company, not your real books)</span>' : '') + '.</p>' +
        '<p class="muted">Building a quote creates the estimate in QuickBooks and attaches its PDF to the email. ' +
        'When the payment lands, that estimate becomes an invoice with the payment recorded against it.</p>' +
        '<div id="qtax"><p class="muted">Checking how your books handle tax...</p></div>' +
        '<p><button class="ghost" onclick="qboDisconnect()">Disconnect</button></p>';
    } else {
      html += '<p class="muted">Not connected. Quotes and payments still work, they just do not reach your books by themselves.</p>' +
        '<ol class="steps">' +
        '<li>Open <a href="https://developer.intuit.com/app/developer/dashboard" target="_blank" rel="noopener">the Intuit developer dashboard</a> and create an app with the <b>Accounting</b> scope.</li>' +
        '<li>Add this exact redirect URI to it:<br><code class="copy" id="qredir">' + esc(location.origin + '/api/admin/qbo/callback') + '</code> ' +
        '<button class="ghost small" onclick="copyText(\'qredir\')">Copy</button></li>' +
        '<li>Paste the client id and secret here, then press Connect and pick your company.</li>' +
        '</ol>' +
        '<div class="form"><label>Client id<input id="qcid" autocomplete="off"></label>' +
        '<label>Client secret<input id="qcs" type="password" autocomplete="off"></label>' +
        '<label class="check"><input type="checkbox" id="qsand"> These are sandbox keys, not production</label></div>' +
        '<p><button class="primary" onclick="qboConnect()">Save and connect</button></p>';
      if (qb.hasApp) html += '<p class="muted">Keys are already saved. <a href="/api/admin/qbo/start">Pick your company</a> if you did not finish last time.</p>';
    }
    html += '</div>';

    html += '<div class="card"><h2>Payments</h2><p>' +
      (me.sentoo === 'mock'
        ? 'Sentoo is in sandbox mode. Quotes still get a payment link so the whole flow can be clicked through, it just is not real money yet.'
        : 'Sentoo is live.') +
      '</p><p class="muted">The webhook URL to give Sentoo is <code>' + esc(location.origin) + '/api/webhooks/sentoo</code>, and <code>' + esc(location.host) + '</code> has to be on their allowed return address list.</p></div>';

    view.innerHTML = html;
    if (qb.connected && !qb.needsReconnect) loadTaxCodes(qb);
  }).catch(showError);
}

/**
 * Tax is the one thing here nobody should guess at. QuickBooks is asked which
 * codes this company actually has, the owner picks the one that matches what
 * he is required to charge, and every estimate line carries it from then on.
 */
function loadTaxCodes(qb) {
  var box = document.getElementById('qtax');
  if (!box) return;
  api('/qbo/taxcodes').then(function (r) {
    var codes = r.codes || [];
    if (!codes.length) {
      box.innerHTML = '<p class="muted">Your books do not use tax codes, so quotes go out untaxed.</p>';
      return;
    }
    var h = '<label class="inline">Tax on every quote line ' +
      '<select id="qtaxsel" onchange="saveTaxCode()">' +
      '<option value="">No tax code</option>';
    for (var i = 0; i < codes.length; i++) {
      h += '<option value="' + esc(codes[i].id) + '"' +
        (String(r.chosen) === String(codes[i].id) ? ' selected' : '') + '>' + esc(codes[i].name) +
        (codes[i].pct ? ' (' + codes[i].pct + '%)' : '') + '</option>';
    }
    h += '</select></label>' +
      '<p class="muted">Pick the one that matches the OB you are required to charge. ' +
      'The same rate is added to the quote total here, so what the customer pays and what ' +
      'QuickBooks invoices are the same number. If A3D does not charge OB, leave it on <b>No tax code</b>.</p>';
    box.innerHTML = h;
  }).catch(function (e) {
    box.innerHTML = '<p class="muted">Could not read your tax codes: ' + esc(e.message) + '</p>';
  });
}

function saveTaxCode() {
  var sel = document.getElementById('qtaxsel');
  api('/qbo/taxcode', { method: 'POST', body: JSON.stringify({ id: sel.value }) })
    .then(function (r) {
      alert(r.chosen
        ? 'Quotes now add ' + (r.pct || 0) + '% ' + (r.name || 'tax') + ', matching QuickBooks.'
        : 'Quotes now go out with no tax.');
    })
    .catch(function (e) { alert(e.message); });
}

function copyText(id) {
  var el = document.getElementById(id);
  navigator.clipboard.writeText(el.textContent).then(function () { el.classList.add('copied'); });
}

function qboConnect() {
  var id = document.getElementById('qcid').value.trim();
  var secret = document.getElementById('qcs').value.trim();
  if (!id || !secret) return alert('Both fields are needed.');
  api('/qbo/app', {
    method: 'POST',
    body: JSON.stringify({ client_id: id, client_secret: secret, sandbox: document.getElementById('qsand').checked }),
  }).then(function () { location.href = '/api/admin/qbo/start'; })
    .catch(function (e) { alert(e.message); });
}

function qboDisconnect() {
  if (!confirm('Disconnect QuickBooks? Estimates and invoices will stop being created.')) return;
  api('/qbo/disconnect', { method: 'POST' }).then(settings).catch(showError);
}

function gmailConnect() {
  var id = document.getElementById('gcid').value.trim();
  var secret = document.getElementById('gcs').value.trim();
  if (!id || !secret) return alert('Both fields are needed.');
  api('/gmail/app', { method: 'POST', body: JSON.stringify({ client_id: id, client_secret: secret }) })
    .then(function () { location.href = '/api/admin/gmail/start'; })
    .catch(function (e) { alert(e.message); });
}

function gmailTest() {
  api('/gmail/test', { method: 'POST' })
    .then(function (r) { alert('Sent to ' + r.sentTo + '. Check your inbox.'); })
    .catch(function (e) { alert(e.message); });
}

function savePin() {
  var a = document.getElementById('pin1').value, b = document.getElementById('pin2').value;
  if (a !== b) { alert('The two PINs are not the same.'); return; }
  api('/pin', { method: 'POST', body: JSON.stringify({ pin: a }) })
    .then(function () { alert('PIN saved. Use it to sign in from now on.'); settings(); })
    .catch(function (e) { alert(e.message); });
}
function signOut() {
  fetch('/api/auth/logout', { method: 'POST' }).then(function () { location.href = '/admin'; });
}

// ---- our own notifications (Web Push) ----
function isIos() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function isHomeScreenApp() { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; }
function b64ToBytes(s) {
  var pad = '='.repeat((4 - s.length % 4) % 4), raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  var out = new Uint8Array(raw.length); for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out;
}
function pushBox(key) {
  var box = document.getElementById('pushbox'); if (!box) return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    box.innerHTML = isIos() && !isHomeScreenApp()
      ? '<p><b>On iPhone, notifications only work from the Home Screen app.</b></p><ol class="steps"><li>Tap the Share button in Safari.</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open <b>A3D Office</b> from your Home Screen, sign in with your PIN, and come back to Settings.</li></ol>'
      : '<p class="muted">This browser cannot show notifications.</p>';
    return;
  }
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(function (reg) {
    return reg.pushManager.getSubscription();
  }).then(function (sub) {
    box.innerHTML = sub && Notification.permission === 'granted'
      ? '<p>On for this device.</p><p><button class="primary" onclick="pushTest()">Send a test notification</button> <button class="ghost" onclick="pushOff()">Turn off on this device</button></p>'
      : '<p><button class="primary" onclick="pushOn(\'' + key + '\')">Turn on notifications for this device</button></p>' +
        (Notification.permission === 'denied' ? '<p class="muted">Notifications are blocked for this app. Allow them in your phone settings first.</p>' : '');
  }).catch(function (e) { box.innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; });
}
function pushOn(key) {
  Notification.requestPermission().then(function (perm) {
    if (perm !== 'granted') throw new Error('Notifications were not allowed.');
    return navigator.serviceWorker.ready;
  }).then(function (reg) {
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  }).then(function (sub) {
    var label = (isIos() ? 'iPhone' : /android/i.test(navigator.userAgent) ? 'Android' : 'Computer') + ', ' + new Date().toLocaleDateString();
    return api('/push/subscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint, label: label }) });
  }).then(function () { settings(); }).catch(function (e) { alert(e.message); });
}
function pushOff() {
  navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) {
    if (!sub) return;
    var ep = sub.endpoint;
    return sub.unsubscribe().then(function () { return api('/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: ep }) }); });
  }).then(function () { settings(); }).catch(function (e) { alert(e.message); });
}
function pushTest() {
  api('/push/test', { method: 'POST' }).then(function () { alert('Sent. Your phone should buzz in a moment.'); }).catch(function (e) { alert(e.message); });
}

function ntfySetup() {
  api('/ntfy/setup', { method: 'POST' }).then(settings).catch(function (e) { alert(e.message); });
}
function ntfyTest() {
  api('/ntfy/test', { method: 'POST' })
    .then(function () { alert('Sent. Check your phone.'); })
    .catch(function (e) { alert(e.message); });
}
function ntfyOff() {
  if (!confirm('Turn off phone notifications? You can turn them back on any time, with a new topic.')) return;
  api('/ntfy/off', { method: 'POST' }).then(settings).catch(showError);
}

function gmailDisconnect() {
  if (!confirm('Disconnect Gmail? Quotes will stop emailing themselves until you connect it again.')) return;
  api('/gmail/disconnect', { method: 'POST' }).then(settings).catch(showError);
}

function showError(err) {
  view.innerHTML = '<div class="flash">' + esc(err.message) + '</div>';
}

function route() {
  var h = location.hash.replace(/^#\/?/, '');
  var parts = h.split('/');
  setNav(parts[0] || '');
  view.className = 'r-' + ((parts[0] || 'dash').split('?')[0]);
  if (parts[0] === 'todo') return todo();
  if (parts[0] === 'board') return board();
  if (parts[0] === 'money') return moneyPage(parts[1]);
  if (parts[0] === 'calc') return calcPage();
  if (parts[0] === 'new') return newOrderForm(parts[1]);
  if (parts[0] === 'orders') return orders();
  if (parts[0] === 'order' && parts[1]) return orderDetail(Number(parts[1]));
  if (parts[0] === 'customers') return customers();
  if (parts[0] === 'customer' && parts[1]) return customerDetail(Number(parts[1]));
  if (parts[0] === 'prices') return prices();
  if (parts[0].split('?')[0] === 'settings') return settings();
  return dashboard();
}
window.addEventListener('hashchange', route);

api('/me').then(function (me) {
  document.getElementById('who').innerHTML = 'Signed in as<br><b>' + esc(me.email) + '</b><br>' +
    (me.sentoo === 'mock' ? '<span style="color:var(--warn)">Sentoo in sandbox mode</span>' : 'Sentoo live');
  route();
}).catch(showError);
</script>
</body>
</html>`;
