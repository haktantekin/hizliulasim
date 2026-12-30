<?php
defined('ABSPATH') || exit;
?>
<script>
(() => {
    const key = 'hu.analytics.theme';
    const root = document.documentElement;
    let dark = true;
    try { dark = localStorage.getItem(key) !== 'light'; } catch {}
    root.classList.toggle('hu-analytics-dark', dark);
    document.addEventListener('DOMContentLoaded', () => {
        const toggle = document.getElementById('hu-analytics-theme');
        if (!toggle) return;
        toggle.setAttribute('aria-checked', String(dark));
        toggle.hidden = false;
        toggle.addEventListener('click', () => {
            dark = root.classList.toggle('hu-analytics-dark');
            toggle.setAttribute('aria-checked', String(dark));
            try { localStorage.setItem(key, dark ? 'dark' : 'light'); } catch {}
        });
    });
})();
</script>
<style>
    .hu-analytics-title { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    #hu-analytics-theme {
        border: 0; padding: 6px 0; background: none; color: inherit;
        font: inherit; font-weight: 500; cursor: pointer; min-height: 40px;
    }
    #hu-analytics-theme span {
        display: inline-block; vertical-align: middle; margin-left: 6px;
        padding: 3px; width: 32px; border-radius: 20px; background: #68768a;
    }
    #hu-analytics-theme span::after {
        content: ""; display: block; width: 16px; height: 16px;
        background: #fff; border-radius: 50%;
    }
    #hu-analytics-theme[aria-checked="true"] span { background: #709ef6; }
    #hu-analytics-theme[aria-checked="true"] span::after { transform: translateX(16px); background: #101b2b; }
    .hu-analytics-dashboard #hu-questions { scroll-margin-top: 56px; }
    .hu-analytics-dashboard #hu-questions td { overflow-wrap: anywhere; }
    .hu-analytics-dashboard :focus-visible { outline: 2px solid var(--hu-link, #2271b1); outline-offset: 2px; }
    .hu-analytics-dashboard :is(.hu-analytics-value, .widefat) { font-variant-numeric: tabular-nums; }
    .hu-analytics-dark {
        color-scheme: dark;
        --hu-bg: #0f151f;
        --hu-card: #171f2d;
        --hu-panel: #1d293b;
        --hu-border: #33435a;
        --hu-ink: #e1e9f5;
        --hu-muted: #aebed3;
        --hu-link: #94c2ff;
        --hu-selected: #233b5c;
        background: var(--hu-bg);
    }
    .hu-analytics-dark :is(body, #wpwrap, #wpcontent) { background: var(--hu-bg); }
    .hu-analytics-dark :is(#wpbody, #wpfooter, .hu-analytics-dashboard) { color: var(--hu-ink); }
    .hu-analytics-dark #wpfooter a { color: var(--hu-link); }
    .hu-analytics-dark .hu-analytics-dashboard :is(h1, h2, h3, h4, strong, label, .widefat td, .widefat th) { color: var(--hu-ink); }
    .hu-analytics-dark .hu-analytics-dashboard :is(.description, figcaption, .hu-analytics-axis, .hu-analytics-flag-placeholder,
        .hu-live-platforms, .hu-analytics-live-status, summary span, small) { color: var(--hu-muted); }
    .hu-analytics-dark .hu-analytics-dashboard :is(a, summary, summary h3) { color: var(--hu-link); }
    .hu-analytics-dark .hu-analytics-dashboard :is(a, summary):hover { color: #c6e1ff; }
    .hu-analytics-dark .hu-analytics-dashboard :is(.hu-analytics-card, .widefat) {
        background: var(--hu-card); border-color: var(--hu-border); box-shadow: none;
    }
    .hu-analytics-dark .hu-analytics-dashboard :is(.hu-analytics-metric, .widefat thead, .widefat tfoot, .nav-tab) {
        background: var(--hu-panel); border-color: var(--hu-border);
    }
    .hu-analytics-dark .hu-analytics-dashboard :is(.nav-tab-wrapper, .widefat th, .widefat td) { border-color: var(--hu-border); }
    .hu-analytics-dark .hu-analytics-dashboard .nav-tab { color: var(--hu-muted); }
    .hu-analytics-dark .hu-analytics-dashboard :is(.nav-tab-active, .nav-tab:hover, .hu-platform-total > *) {
        background: var(--hu-selected); color: var(--hu-ink);
    }
    .hu-analytics-dark .hu-analytics-dashboard .nav-tab-active { border-bottom-color: var(--hu-link); }
    .hu-analytics-dark .hu-analytics-dashboard .striped > tbody > tr:nth-child(odd) { background: #1a2535; }
    .hu-analytics-dark .hu-analytics-dashboard .widefat tbody tr:hover { background: #253449; }
    .hu-analytics-dark .hu-analytics-dashboard .hu-analytics-value { color: #b7d5ff; }
    .hu-analytics-dark .hu-analytics-graph {
        background-image: linear-gradient(to top, #28364a 1px, transparent 1px);
        border-color: var(--hu-border);
    }
    .hu-analytics-dark .hu-analytics-bar { background: #749ff5; }
    .hu-analytics-dark .hu-analytics-dashboard .hu-analytics-live-status[data-error] { color: #ffa7aa; }
    .hu-analytics-dark .hu-analytics-live-status:not([data-error])::before {
        content: ""; display: inline-block; width: 7px; height: 7px; margin-right: 6px;
        border-radius: 50%; background: #58d4ad; vertical-align: 1px;
    }
    .hu-analytics-dark #wpbody-content .notice {
        background: var(--hu-panel); color: var(--hu-ink); box-shadow: none;
        border-top-color: var(--hu-border); border-bottom-color: var(--hu-border); border-right-color: var(--hu-border);
    }
    .hu-analytics-dark #wpbody-content .notice p { color: inherit; }
    .hu-analytics-dark #wpbody-content .notice a { color: var(--hu-link); }
    .hu-analytics-dark #wpbody-content .notice a:hover { color: #c6e1ff; }
    .hu-analytics-dark #wpbody-content .notice .notice-dismiss::before { color: var(--hu-muted); }
    .hu-analytics-dark .hu-analytics-dashboard .hu-analytics-excluded,
    .hu-analytics-dark #wpbody-content .notice.notice-warning {
        background: #40321d; color: #ffd993; border-left-color: #ffc56b;
    }
    .hu-analytics-dark .hu-analytics-dashboard input {
        background: var(--hu-bg); color: var(--hu-ink); border-color: #50647f;
    }
    .hu-analytics-dark .hu-analytics-dashboard input::placeholder { color: var(--hu-muted); }
    .hu-analytics-dark .hu-analytics-dashboard .button {
        background: var(--hu-panel); color: var(--hu-link); border-color: #526c90; box-shadow: none;
    }
    .hu-analytics-dark .hu-analytics-dashboard .button:hover { background: var(--hu-selected); border-color: var(--hu-link); }
    .hu-analytics-dark .hu-analytics-dashboard .button-primary { background: #365fae; color: #fff; border-color: #6e99e9; }
    .hu-analytics-dark .hu-analytics-dashboard .button-primary:hover { background: #426cc0; }
    @media (max-width: 600px) {
        .hu-analytics-dashboard .nav-tab-wrapper { display: flex; gap: 5px; }
        .hu-analytics-dashboard .nav-tab { margin: 0; padding: 6px 8px; font-size: 13px; }
    }
</style>
