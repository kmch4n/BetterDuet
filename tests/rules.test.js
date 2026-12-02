"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const core = require("../extension/core.js");

const rules = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "extension", "rules.json"), "utf8"));
const redirects = rules.filter((r) => r.action.type === "redirect");
const rule = redirects.find((r) => !r.condition.initiatorDomains);
const portalRule = redirects.find((r) => Array.isArray(r.condition.initiatorDomains));
const regex = new RegExp(rule.condition.regexFilter);

function substitute(url, target) {
    const which = target || rule;
    const match = new RegExp(which.condition.regexFilter).exec(url);
    if (!match) {
        return null;
    }
    return which.action.redirect.regexSubstitution.replace("\\1", match[1]);
}

test("GUARD-001: rules.json contains the generic redirect, the portal redirect and the SSO-retry allow rule", () => {
    assert.equal(rules.length, 3);
    assert.equal(redirects.length, 2);
    assert.ok(rule, "generic redirect rule missing");
    assert.ok(portalRule, "portal redirect rule missing");
    assert.equal(rules.filter((r) => r.action.type === "allow").length, 1);
    assert.equal(new Set(rules.map((r) => r.id)).size, rules.length, "rule IDs must be unique");
});

test("GUARD-001: regexFilter matches /gakusei/html pages and the entry page", () => {
    assert.ok(regex.test("https://duet.doshisha.ac.jp/gakusei/html/fb/fb010/FB01002G.html"));
    assert.ok(regex.test("https://duet.doshisha.ac.jp/gakusei/html/fb/fb010/FB01090G.html"));
});

test("GUARD-001: regexFilter does not match other DUET paths or other hosts", () => {
    const urls = [
        "https://duet.doshisha.ac.jp/kokai/html/fi/fi020/FI02001G.html",
        "https://duet.doshisha.ac.jp/front/js/common.js",
        "https://duet.doshisha.ac.jp/betterduet-landing",
        "https://evil.example/gakusei/html/x",
    ];
    for (const url of urls) {
        assert.equal(regex.test(url), false, url);
    }
});

test("GUARD-001: substitution redirects to the landing page with the from parameter", () => {
    assert.equal(
        substitute("https://duet.doshisha.ac.jp/gakusei/html/fb/fb010/FB01002G.html"),
        "https://duet.doshisha.ac.jp/betterduet-landing?from=fb/fb010/FB01002G.html",
    );
});

test("GUARD-001: rule applies only to GET main_frame requests", () => {
    assert.deepEqual(rule.condition.requestMethods, ["get"]);
    assert.deepEqual(rule.condition.resourceTypes, ["main_frame"]);
});

test("GUARD-004 the SSO retry entry URL is allowed and nothing else is", () => {
    const allow = rules.find((r) => r.action.type === "allow");
    assert.ok(allow, "allow rule missing");
    for (const redirect of redirects) {
        assert.ok(allow.priority > redirect.priority, "allow must beat redirect " + redirect.id);
    }
    assert.deepEqual(allow.condition.resourceTypes, ["main_frame"]);
    assert.deepEqual(allow.condition.requestMethods, ["get"]);
    // urlFilter "|...|" anchors both ends, so it matches exactly this URL.
    const filter = allow.condition.urlFilter;
    assert.ok(filter.startsWith("|") && filter.endsWith("|"), "urlFilter must be anchored at both ends");
    const exact = filter.slice(1, -1);
    assert.equal(exact, require("../extension/core.js").SSO_RETRY_URL);
    assert.ok(!/[*^]/.test(exact), "urlFilter must not contain wildcards or separators");
});

test("GUARD-001 the portal rule tags SSO-portal navigations with via=portal", () => {
    assert.deepEqual(portalRule.condition.initiatorDomains, ["doshisha.ex-tic.com"]);
    assert.equal(portalRule.condition.regexFilter, rule.condition.regexFilter);
    assert.deepEqual(portalRule.condition.requestMethods, ["get"]);
    assert.deepEqual(portalRule.condition.resourceTypes, ["main_frame"]);
    assert.ok(portalRule.priority > rule.priority, "the portal rule must win over the generic redirect");
    for (const from of ["fb/fb010/FB01001G.html", "fb/fb010/FB01090G.html", "fb/fb990/FB99999G.html"]) {
        assert.equal(
            substitute("https://duet.doshisha.ac.jp/gakusei/html/" + from, portalRule),
            "https://duet.doshisha.ac.jp/betterduet-landing?from=" + from + "&via=" + core.PORTAL_VIA,
        );
    }
});

test("GUARD-001 the generic rule adds no via parameter", () => {
    assert.ok(!substitute("https://duet.doshisha.ac.jp/gakusei/html/fb/fb010/FB01001G.html").includes("via="));
});
