@accounts
Feature: Accounts follow the service answer

  Scenario: Every account of the service answer is on the screen
    Given the customer opens the shell
    When the customer navigates to the accounts micro app
    Then every account the service returned is listed with its state
