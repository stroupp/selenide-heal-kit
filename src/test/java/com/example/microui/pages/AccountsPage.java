package com.example.microui.pages;

import static com.codeborne.selenide.Condition.text;
import static com.codeborne.selenide.Condition.visible;
import static com.example.microui.support.Shell.byTestId;

public class AccountsPage {
    public void shouldListAccount(String accountId, String name) {
        byTestId("accounts-page").shouldBe(visible);
        byTestId("accounts-item-" + accountId).shouldHave(text(name));
    }
}
