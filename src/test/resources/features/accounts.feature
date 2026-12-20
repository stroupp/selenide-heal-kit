@accounts
Feature: Accounts follow the service answer

  Scenario: Every account of the service answer is on the screen
    Given the customer opens the shell
    When the customer navigates to the accounts micro app
    Then every account the service returned is listed with its state

  @degistirilmis-cevap
  Scenario: K02 A blocked account carries the blocked mark
    Given the accounts service answers with every account blocked
    And the customer opens the shell
    When the customer navigates to the accounts micro app
    Then every account the service returned is listed with its state
    And an old style request also sees every account blocked

  @degistirilmis-cevap
  Scenario: K03 An empty answer shows an empty list
    Given the accounts service answers with no account and status 203
    And the customer opens the shell
    When the customer navigates to the accounts micro app
    Then no account is listed and the page saw status 203
