package com.example.microui.pages;

import static com.codeborne.selenide.Condition.visible;
import static com.codeborne.selenide.Selenide.$;
import static com.codeborne.selenide.Selenide.open;

public class ShellPage {
    // ui.version=v2 opens the release in which some test ids were renamed (used to exercise healing).
    private final String baseUrl = System.getProperty("app.url", "http://127.0.0.1:5173/")
        + "?ui=" + System.getProperty("ui.version", "v1");

    public void openShell() {
        open(baseUrl);
        $("[data-test-id='shell-header']").shouldBe(visible);
    }

    public void goToTransfer() {
        $("[data-test-id='shell-nav-transfer']").click();
    }

    public void goToAccounts() {
        $("[data-test-id='shell-nav-accounts']").click();
    }

    public void goToCards() {
        $("[data-test-id='shell-nav-cards']").click();
    }
}
