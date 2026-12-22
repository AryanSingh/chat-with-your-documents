Feature: Long PDFs full of tables
  My files are long PDFs full of tables, not neat text.

  Background:
    Given I am signed in

  Scenario: A cell keeps its row and its column
    Given I have uploaded the fixture "price-table.pdf"
    When I ask "What does the Pro plan cost per month?"
    Then the model was sent a single line containing "Plan: Pro" and "Monthly: 49"

  Scenario: Column headers follow a table onto the next page
    Given I have uploaded the fixture "multipage-table.pdf"
    When I ask "What is the Q3 revenue for region R-57?"
    Then the model was sent a single line containing "Region: R-57" and "Q3:"

  Scenario: An answer deep in a long document is found and its page is cited
    Given I have uploaded the fixture "long-report.pdf"
    And the model claims "The Osprey reserve is 7,315." quoting the line about "Osprey"
    When I ask "What is the Osprey reserve?"
    Then it cites page 143
    And the citation has a highlight on page 143
