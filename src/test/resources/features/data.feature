@data
Feature: Test data through the kit

  Scenario: A scenario inserts its own rows
    Given a test customer with a card limit of 5000
    Then the stored card limit of the test customer is 5000

  Scenario: Rows of the previous scenario were removed
    Then no test customer is left in the database
