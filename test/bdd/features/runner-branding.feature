Feature: Runner attribution placement

  @BDD @US4 @FR-017 @BDD-US4-FR017 @BDD-US4-OPT050 @BDD-US4-OPT051 @BDD-US4-OPT052 @BDD-US4-OPT053 @runner-branding-browser
  Scenario: A Free owner saves each preferred attribution position
    Given a Free Runner has an active broadcast without playable clips
    When its owner opens the Runner appearance settings
    Then choosing top-left persists and the preview and generated presentation use that corner
    When its owner returns to the Runner appearance settings
    Then choosing top-right persists and the preview and generated presentation use that corner
    When its owner returns to the Runner appearance settings
    Then choosing bottom-left persists and the preview and generated presentation use that corner
    When its owner returns to the Runner appearance settings
    Then choosing bottom-right persists and the preview and generated presentation use that corner
