Feature: Uploads get finished
  A restart or someone else's large file must not leave my document stuck.

  Scenario: Work interrupted by a crash resumes at the next start
    Given I am signed in
    And processing is paused
    And I have started uploading "notes.txt" containing "The gate code is 4417."
    And the server crashes while processing it
    When the server starts again
    Then the document is ready

  Scenario: A clean restart does not count as a failed attempt
    Given I am signed in
    And processing takes a long time
    And I have started uploading "notes.txt" containing "The gate code is 4417."
    When the server is restarted 5 times while processing
    Then the document is ready

  Scenario: My upload does not wait behind another person's queue
    Given "alice" is signed in
    And processing is paused
    And I have started uploading "one.txt" containing "First file."
    And I have started uploading "two.txt" containing "Second file."
    And "bob" is signed in
    And I have started uploading "three.txt" containing "Third file."
    Then the first two files taken for processing belong to different people

  Scenario: A file far longer than any real document is refused with a reason
    Given I am signed in
    When I upload a text file with 9000 paragraphs
    Then the document has failed with a reason mentioning "too long"

  Scenario: Every passage of a long file is indexed under its own text
    Given I am signed in
    When I upload a text file with 60 paragraphs of different lengths
    Then every stored passage has the vector of its own text
