Feature: Answers I can rely on
  A wrong answer is worse than no answer, and I need to see where each answer came from.

  Background:
    Given I am signed in
    And I have uploaded "lease.txt" containing:
      """
      The monthly rent is 1,200 EUR, payable on the first day of each month.
      Either party may end this lease with 60 days written notice.
      """

  Scenario: An answer shows its source
    Given the model claims "The monthly rent is 1,200 EUR." quoting "monthly rent is 1,200 EUR"
    When I ask "How much is the rent?"
    Then the answer contains "The monthly rent is 1,200 EUR."
    And it cites "lease.txt" with the quote "monthly rent is 1,200 EUR"

  Scenario: An invented quote is withheld
    Given the model claims "Pets are allowed." quoting "pets are allowed in the flat"
    When I ask "Can I keep a dog?"
    Then I am told the answer was not found
    And 1 statement was withheld
    And the response does not contain "Pets are allowed"

  Scenario: A real quote with the wrong number is withheld
    Given the model claims "The notice period is 90 days." quoting "60 days written notice"
    When I ask "What is the notice period?"
    Then I am told the answer was not found
    And the response does not contain "90 days"

  Scenario: A real quote that does not support the claim is withheld
    Given the model claims "Only the landlord may end the lease." quoting "Either party may end this lease"
    And the support check rejects "Only the landlord may end the lease."
    When I ask "Who can end the lease?"
    Then I am told the answer was not found

  Scenario: A misquote gets one chance to be corrected, under the same checks
    Given the model claims "The monthly rent is 1,200 EUR." misquoting it first and then quoting "monthly rent is 1,200 EUR"
    When I ask "How much is the rent?"
    Then the answer contains "The monthly rent is 1,200 EUR."
    And the model was asked to answer 2 times

  Scenario: A misquote is also corrected when the rest of the answer was fine
    Given the model claims "Either party may end the lease." quoting "Either party may end this lease"
    And the model claims "The monthly rent is 1,200 EUR." misquoting it first and then quoting "monthly rent is 1,200 EUR"
    When I ask "How much is the rent, and who can end the lease?"
    Then the answer contains "Either party may end the lease."
    And the answer contains "The monthly rent is 1,200 EUR."

  Scenario: A repeated misquote is withheld
    Given the model claims "Pets are allowed." quoting "pets are allowed in the flat"
    When I ask "Can I keep a dog?"
    Then I am told the answer was not found
    And the model was asked to answer 2 times

  Scenario: Supported statements survive when others are withheld
    Given the model claims "The monthly rent is 1,200 EUR." quoting "monthly rent is 1,200 EUR"
    And the model claims "Rent rises yearly." quoting "rent rises every year"
    When I ask "Tell me about the rent"
    Then the answer contains "The monthly rent is 1,200 EUR."
    And 1 statement was withheld

  Scenario: No answer is shown when the support check is down
    Given the model claims "The monthly rent is 1,200 EUR." quoting "monthly rent is 1,200 EUR"
    And the support check fails
    When I ask "How much is the rent?"
    Then the request fails with "answer_unavailable"
    And the response does not contain "1,200 EUR"

  Scenario: Without a model I still get passages, not guesses
    Given no model is configured
    When I ask "monthly rent"
    Then I get quotes only
    And a related passage from "lease.txt" is shown
