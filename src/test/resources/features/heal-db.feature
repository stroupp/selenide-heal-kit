# Kit scenarios, run by tools/db.mjs with a tag filter. In a normal run they do nothing.
Feature: Heal kit test data tools

  @heal-db-schema
  Scenario: Kit writes the table structure
    Given the kit writes the structure of the requested tables

  @heal-db-check
  Scenario: Kit checks the database connections
    Given the kit checks the database connections

  @heal-db-cleanup
  Scenario: Kit removes leftover test rows
    Given the kit removes leftover test rows
