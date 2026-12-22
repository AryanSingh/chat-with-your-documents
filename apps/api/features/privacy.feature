Feature: My documents are private
  Nobody else should ever see them, or anything taken from them.

  Background:
    Given "alice" is signed in
    And "alice" has uploaded "salary.txt" containing "Alice Moreau earns 98,000 EUR per year."
    And "bob" is signed in

  Scenario: Another user cannot list, open, replace or delete my document
    Then "bob" sees no documents
    And "bob" gets "not_found" for every action on "alice"'s "salary.txt"

  Scenario: Another user's question never reaches my text
    When "bob" asks "How much does Alice Moreau earn?"
    Then no text from "salary.txt" was sent to the model
    And "bob" is told the answer was not found

  Scenario: Naming my document id does not open it
    When "bob" asks "How much does Alice earn?" about "alice"'s "salary.txt"
    Then the request fails with "not_found"

  Scenario: Another user cannot read or continue my conversation
    Given "alice" has asked "What do I earn?"
    Then "bob" gets "not_found" for every action on "alice"'s conversation

  Scenario: The database itself refuses when application code forgets
    Then a query for all chunks run as "bob" returns no rows
    And a query for all chunks run as nobody returns no rows

  Scenario: Signing out ends access
    When "alice" signs out
    Then "alice"'s old session is rejected
