package com.example.microui.hooks;

import com.codeborne.selenide.Selenide;
import com.codeborne.selenide.WebDriverRunner;
import io.cucumber.java.After;
import io.cucumber.java.AfterStep;
import io.cucumber.java.BeforeStep;
import io.cucumber.java.Scenario;
import org.openqa.selenium.WebDriver;
import org.openqa.selenium.json.Json;

import java.io.IOException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * The service calls the page made, as the browser saw them: address, method, status and the JSON
 * answer. Lets a scenario check the screen against what the service returned right now, instead of
 * against fixed values:
 *
 * <pre>
 *   ServiceCalls.Call call = ServiceCalls.last("/api/accounts");   // waits for the call
 *   List&lt;Map&lt;String, Object&gt;&gt; accounts = call.json();            // then compare with the page
 * </pre>
 *
 * Recording is on when a test calls {@link #start()} or the run has -Dheal.calls=true (the kit's
 * tools/servis.mjs does that and also names a file outside the project, -Dheal.calls.file, where the
 * calls of every scenario are written). The answers hold real values: never print them, never write
 * them into the project folder.
 */
public class ServiceCalls {

    /** One finished call. The body is null when the answer was not JSON. */
    public static final class Call {
        public final String url;
        public final String method;
        public final int status;
        public final long millis;
        public final String body;

        Call(Map<String, Object> raw) {
            url = String.valueOf(raw.get("url"));
            method = String.valueOf(raw.get("method"));
            status = ((Number) raw.get("status")).intValue();
            millis = ((Number) raw.get("ms")).longValue();
            body = raw.get("body") == null ? null : String.valueOf(raw.get("body"));
        }

        /** The answer as maps, lists, strings, numbers and booleans. */
        @SuppressWarnings("unchecked")
        public <T> T json() {
            return (T) new Json().toType(body, Object.class);
        }
    }

    // Wraps fetch and XMLHttpRequest of the page and keeps every finished call in window.__healCalls.
    private static final String HOOK_JS = """
        (function () {
          if (window.__healCalls) return;
          var calls = window.__healCalls = [];
          var LIMIT = 300, BODY = 300000;
          function keep(entry) { if (calls.length < LIMIT) calls.push(entry); return entry; }
          function isJson(type) { return String(type || '').toLowerCase().indexOf('json') >= 0; }
          var originalFetch = window.fetch;
          if (originalFetch) {
            window.fetch = function (input, init) {
              var started = Date.now();
              var url = typeof input === 'string' ? input : (input && input.url) || String(input);
              var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
              return originalFetch.apply(this, arguments).then(function (response) {
                var entry = { url: url, method: method, status: response.status, ms: Date.now() - started, body: null, done: true };
                if (isJson(response.headers.get('content-type'))) {
                  entry.done = false;
                  response.clone().text().then(function (text) { entry.body = text.slice(0, BODY); entry.done = true; },
                    function () { entry.done = true; });
                }
                keep(entry);
                return response;
              }, function (error) {
                keep({ url: url, method: method, status: 0, ms: Date.now() - started, body: null, done: true });
                throw error;
              });
            };
          }
          var open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.open = function (method, url) {
            this.__heal = { method: String(method).toUpperCase(), url: String(url) };
            return open.apply(this, arguments);
          };
          XMLHttpRequest.prototype.send = function () {
            var xhr = this, info = xhr.__heal, started = Date.now();
            if (info) {
              xhr.addEventListener('loadend', function () {
                var body = null;
                try {
                  if (xhr.responseType === 'json' && xhr.response != null) body = JSON.stringify(xhr.response).slice(0, BODY);
                  else if ((xhr.responseType === '' || xhr.responseType === 'text') && isJson(xhr.getResponseHeader('content-type'))) body = xhr.responseText.slice(0, BODY);
                } catch (ignored) { }
                keep({ url: info.url, method: info.method, status: xhr.status, ms: Date.now() - started, body: body, done: true });
              });
            }
            return send.apply(this, arguments);
          };
        })();
        """;

    // Takes the finished calls out of the page, so a later page load does not lose them.
    private static final String DRAIN_JS = """
        var calls = window.__healCalls || [];
        var finished = [];
        for (var i = calls.length - 1; i >= 0; i--) {
          if (calls[i].done) finished.unshift(calls.splice(i, 1)[0]);
        }
        return JSON.stringify(finished);
        """;

    private static final ThreadLocal<List<Call>> SEEN = ThreadLocal.withInitial(ArrayList::new);
    private static final ThreadLocal<WebDriver> HOOKED = new ThreadLocal<>();
    private static final ThreadLocal<Boolean> WANTED = ThreadLocal.withInitial(() -> Boolean.getBoolean("heal.calls"));

    /** Starts recording in the open browser: for the page that is open and for every page opened after it. */
    public static void start() {
        WANTED.set(true);
        if (!WebDriverRunner.hasWebDriverStarted()) {
            return; // the BeforeStep hook installs it once the browser is open
        }
        WebDriver driver = WebDriverRunner.getWebDriver();
        if (HOOKED.get() == driver) {
            return;
        }
        try {
            // Chromium browsers (Edge, Chrome): run the hook before any script of every new page.
            Method cdp = driver.getClass().getMethod("executeCdpCommand", String.class, Map.class);
            cdp.invoke(driver, "Page.addScriptToEvaluateOnNewDocument", Map.of("source", HOOK_JS));
        } catch (ReflectiveOperationException | RuntimeException notChromium) {
            // Other drivers: only pages already open are hooked; calls made while a new page loads are missed.
        }
        Selenide.executeJavaScript(HOOK_JS);
        HOOKED.set(driver);
    }

    /** Every call seen in this scenario so far, oldest first. */
    public static List<Call> all() {
        drain();
        return new ArrayList<>(SEEN.get());
    }

    /**
     * The newest call whose address contains the given text. Waits up to ten seconds for it; fails
     * with a clear message when the page never made such a call.
     */
    public static Call last(String addressPart) {
        long deadline = System.currentTimeMillis() + 10_000;
        while (true) {
            List<Call> calls = all();
            for (int i = calls.size() - 1; i >= 0; i--) {
                if (calls.get(i).url.contains(addressPart)) {
                    return calls.get(i);
                }
            }
            if (System.currentTimeMillis() > deadline) {
                throw new AssertionError("HEAL-SERVIS cagri-yok: sayfa adresinde '" + addressPart + "' gecen bir servis cagrisi yapmadi"
                    + (HOOKED.get() == null ? " (kayit baslamamis: ServiceCalls.start() ya da -Dheal.calls=true)" : ""));
            }
            Selenide.sleep(200);
        }
    }

    @SuppressWarnings("unchecked")
    private static void drain() {
        if (HOOKED.get() == null || !WebDriverRunner.hasWebDriverStarted()) {
            return;
        }
        try {
            String finished = Selenide.executeJavaScript(DRAIN_JS);
            for (Map<String, Object> raw : (List<Map<String, Object>>) new Json().toType(finished, Object.class)) {
                SEEN.get().add(new Call(raw));
            }
        } catch (RuntimeException pageGone) {
            // between two pages there is nothing to read
        }
    }

    // ---------- hooks ----------

    @BeforeStep(order = 20000)
    public void installWhenBrowserIsOpen() {
        if (WANTED.get() && WebDriverRunner.hasWebDriverStarted() && HOOKED.get() != WebDriverRunner.getWebDriver()) {
            start();
        }
    }

    @AfterStep(order = 20000)
    public void collectAfterStep() {
        drain();
    }

    // Runs before hooks that close the browser. Writes the calls only where the run asked for it.
    @After(order = 20001)
    public void saveAndReset(Scenario scenario) {
        try {
            String file = System.getProperty("heal.calls.file", "");
            if (!file.isBlank() && HOOKED.get() != null) {
                Selenide.sleep(300); // let the last answers finish
                List<Call> calls = all();
                StringBuilder line = new StringBuilder("{\"scenario\":").append(new Json().toJson(scenario.getName())).append(",\"calls\":[");
                for (int i = 0; i < calls.size(); i++) {
                    Call call = calls.get(i);
                    line.append(i == 0 ? "" : ",").append(new Json().toJson(Map.of(
                        "url", call.url, "method", call.method, "status", call.status, "ms", call.millis,
                        "body", call.body == null ? "" : call.body)).replace("\n", " "));
                }
                Path out = Path.of(file);
                if (out.getParent() != null) {
                    Files.createDirectories(out.getParent());
                }
                Files.writeString(out, line.append("]}\n"), StandardCharsets.UTF_8, StandardOpenOption.CREATE, StandardOpenOption.APPEND);
            }
        } catch (IOException | RuntimeException error) {
            System.err.println("HEAL-SERVIS kayit yazilamadi: " + error.getClass().getSimpleName());
        } finally {
            SEEN.remove();
            HOOKED.remove();
            WANTED.remove();
        }
    }
}
