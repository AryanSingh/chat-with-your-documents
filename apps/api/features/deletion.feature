Feature: Deleted means gone
  When I delete something, I expect it to be gone.

  Background:
    Given I am signed in
    And I have uploaded "merger.txt" containing "The purchase price of Falconbridge is 41 million."
    And the model claims "The price is 41 million." quoting "purchase price of Falconbridge is 41 million"
    And I have asked "What is the price?"

  Scenario: Nothing taken from the document is left anywhere in the database
    When I delete "merger.txt"
    Then no table contains "Falconbridge"
    And no table contains "41 million"

  Scenario: The earlier answer is erased, and says why
    When I delete "merger.txt"
    Then that earlier answer says its source was deleted

  Scenario: Later questions cannot reach it
    When I delete "merger.txt"
    And I ask "What was the price again?"
    Then the model was not sent "Falconbridge"
    And the model was not sent "41 million"

  Scenario: Deleting while the file is still processing leaves nothing behind
    Given processing is paused
    And I have started uploading "draft.txt" containing "Project Nightjar launches in May."
    When I delete "draft.txt"
    And processing resumes
    Then no table contains "Nightjar"

  Scenario: Deleting while an answer is being written discards the answer
    Given "merger.txt" is deleted while the model is answering
    When I ask "What is the price?"
    Then the response does not contain "41 million"
    And no table contains "41 million"

  Scenario: Deleting a conversation removes its messages
    When I delete the conversation
    Then no table contains "What is the price?"
