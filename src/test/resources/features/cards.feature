@cards
Feature: Card limit

  @smoke
  Scenario: Card limit page opens in the shell
    Given the customer opens the shell
    When the customer navigates to the cards micro app
    Then the card limit form is shown

  Scenario: Customer sets a temporary card limit
    Given the customer opens the shell
    When the customer navigates to the cards micro app
    And the customer sets a temporary "platinum" card limit of 7500 TRY
    Then the card limit result mentions "platinum card set to 7500 TRY (temporary)"

  Scenario: Empty limit is rejected
    Given the customer opens the shell
    When the customer navigates to the cards micro app
    And the customer saves the card limit without entering a value
    Then the card limit error "Enter a valid limit." is shown
