# Synthetic access decision
Input must be an object with role (viewer or editor), suspended (boolean), action (read or write), and ownerApproved (boolean). Invalid input returns invalid. Suspended users return deny for every action. Otherwise read returns allow for either role. Write requires editor AND ownerApproved=true; all other writes return deny. Extra object fields are ignored.
