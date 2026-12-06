package com.example.microui.support;

import static com.codeborne.selenide.Selectors.shadowCss;
import static com.codeborne.selenide.Selectors.shadowDeepCss;
import static com.codeborne.selenide.Selenide.$;

import com.codeborne.selenide.SelenideElement;

/**
 * The only place that knows how the shell hosts micro apps.
 * Page Objects call these helpers instead of writing shadow selectors themselves.
 */
public final class Shell {
    private Shell() {
    }

    /** Finds an element by test id anywhere on the page, through any number of open shadow roots. */
    public static SelenideElement byTestId(String testId) {
        return $(shadowDeepCss("[data-test-id='" + testId + "']"));
    }

    /** Finds an element directly inside one micro app's shadow root (not inside nested components). */
    public static SelenideElement inMicroApp(String microAppTag, String css) {
        return $(shadowCss(css, microAppTag));
    }
}
