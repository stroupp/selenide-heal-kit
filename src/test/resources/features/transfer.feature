Feature: Micro UI shell

  Scenario: Successful transfer
    Given the customer opens the shell
    When the customer navigates to the transfer micro app
    And the customer transfers 100 TRY to "Test Recipient"
    Then the transfer confirmation for "Test Recipient" is shown

  Scenario: Shadow DOM hides the micro app from plain selectors
    Given the customer opens the shell
    When the customer navigates to the transfer micro app
    Then the transfer form is hidden from plain selectors

  Scenario: Switching between micro apps
    Given the customer opens the shell
    When the customer navigates to the transfer micro app
    And the customer navigates to the accounts micro app
    Then the "savings" account "Savings account" is listed
