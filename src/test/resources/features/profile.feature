@profile
Feature: Profile

  @smoke
  Scenario: Profile page opens in the shell
    Given the customer opens the shell
    When the customer navigates to the profile micro app
    Then the profile form is shown

  Scenario: Customer saves the profile
    Given the customer opens the shell
    When the customer navigates to the profile micro app
    And the customer saves the profile of "Test Person" with e-mail "test.person@example.test"
    Then the profile result mentions "Profile of Test Person saved as retail with newsletter"
