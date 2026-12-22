Feature: Only the latest version answers
  I often upload a newer version of a document. I can't have answers coming from the old one.

  Background:
    Given I am signed in
    And I have uploaded "policy.txt" containing "Employees receive 20 days of annual leave."

  Scenario: The old text is never used after a replacement
    When I replace "policy.txt" with "Employees receive 25 days of annual leave."
    And I ask "How much annual leave?"
    Then the model was sent "25 days"
    And the model was not sent "20 days"
    And nothing containing "20 days" is stored as document text

  Scenario: The old version stops answering while the new one is still processing
    Given processing is paused
    When I replace "policy.txt" with "Employees receive 25 days of annual leave."
    And I ask "How much annual leave?"
    Then the model was not sent "20 days"
    And I am told "policy.txt" was left out

  Scenario Outline: A file that looks like a new version asks before adding a second copy
    When I upload "<name>" containing "Employees receive 25 days of annual leave."
    Then I am asked whether it replaces "policy.txt"

    Examples:
      | name                    |
      | policy.txt              |
      | Policy_v2.txt           |
      | policy (1).txt          |
      | policy-final-2026.txt   |

  Scenario: I can keep both when they are different documents
    When I upload "policy.txt" containing "Travel policy: book economy class." and keep both
    Then I have 2 documents

  Scenario: Earlier answers from the old version are marked
    Given the model claims "Annual leave is 20 days." quoting "20 days of annual leave"
    And I have asked "How much annual leave?"
    When I replace "policy.txt" with "Employees receive 25 days of annual leave."
    Then that earlier answer is marked outdated
    And its citation still says version 1
    And a follow-up question does not send "20 days" to the model

  Scenario: A replacement that cannot be read does not silently bring the old one back
    When I replace "policy.txt" with an unreadable file
    Then "policy.txt" is shown as failed with a reason
    And asking "How much annual leave?" does not send "20 days" to the model
    When I restore the previous version of "policy.txt"
    And I ask "How much annual leave?"
    Then the model was sent "20 days"

  Scenario: An answer in progress is discarded when its source is replaced
    Given the model claims "Annual leave is 20 days." quoting "20 days of annual leave"
    And "policy.txt" is replaced with "Employees receive 25 days of annual leave." while the model is answering
    When I ask "How much annual leave?"
    Then the response does not contain "20 days"
