package com.example.microui.pages;

import static com.codeborne.selenide.Condition.text;
import static com.codeborne.selenide.Condition.visible;
import static com.codeborne.selenide.Selenide.$;
import static com.example.microui.support.Shell.byTestId;

public class ProfilePage {
    public void open() {
        $("[data-test-id='shell-nav-profile']").click();
    }

    public void shouldShowForm() {
        byTestId("profile-page").shouldBe(visible);
        byTestId("profile-input-full-name").shouldBe(visible);
        byTestId("profile-btn-save").shouldBe(visible);
        byTestId("contact-section-input-e-mail").shouldBe(visible);
    }

    public void save(String name, String email) {
        // The library input puts the test id on its wrapper; the field itself is the input inside it.
        byTestId("profile-input-full-name").$("input").setValue(name);
        byTestId("contact-section-input-e-mail").setValue(email);
        byTestId("contact-section-checkbox-newsletter").setSelected(true);
        byTestId("profile-btn-save").click();
    }

    public void shouldShowResult(String expected) {
        byTestId("profile-alert-result").shouldHave(text(expected));
    }
}
