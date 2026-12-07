const choices = ["rock", "paper", "scissors"];
const choiceIcons = {
  rock: "✊",
  paper: "✋",
  scissors: "✌️",
};

const playerScoreElement = document.querySelector("#player-score");
const computerScoreElement = document.querySelector("#computer-score");
const playerChoiceElement = document.querySelector("#player-choice");
const computerChoiceElement = document.querySelector("#computer-choice");
const resultElement = document.querySelector("#result");
const gameHintElement = document.querySelector("#game-hint");
const moveButtons = document.querySelectorAll(".move-button");
const resetButton = document.querySelector("#reset");
const cameraVideo = document.querySelector("#camera-video");
const cameraPlaceholder = document.querySelector("#camera-placeholder");
const cameraStatus = document.querySelector("#camera-status");
const startCameraButton = document.querySelector("#start-camera");
const stopCameraButton = document.querySelector("#stop-camera");

let playerScore = 0;
let computerScore = 0;
let gameOver = false;
let cameraStream = null;
let handLandmarker = null;
let detectionFrame = null;
let lastVideoTime = -1;
let lastDetectionTime = 0;
let stableGesture = null;
let stableSince = 0;
let waitingForRelease = false;
let releaseSince = 0;

const visionVersion = "1.3.0";
const gestureHoldDuration = 500;
const gestureReleaseDuration = 350;

function setCameraStatus(message, state) {
  cameraStatus.textContent = message;
  if (state) {
    cameraStatus.dataset.state = state;
  } else {
    delete cameraStatus.dataset.state;
  }
}

function playRound(playerChoice) {
  if (gameOver) return;

  const computerChoice = choices[Math.floor(Math.random() * choices.length)];
  playerChoiceElement.textContent = choiceIcons[playerChoice];
  computerChoiceElement.textContent = choiceIcons[computerChoice];

  if (playerChoice === computerChoice) {
    resultElement.textContent = "It's a tie!";
    resultElement.dataset.result = "tie";
    return;
  }

  const playerWins =
    (playerChoice === "rock" && computerChoice === "scissors") ||
    (playerChoice === "paper" && computerChoice === "rock") ||
    (playerChoice === "scissors" && computerChoice === "paper");

  if (playerWins) {
    playerScore += 1;
    resultElement.textContent = "You win this round!";
    resultElement.dataset.result = "win";
  } else {
    computerScore += 1;
    resultElement.textContent = "Computer wins this round!";
    resultElement.dataset.result = "lose";
  }

  playerScoreElement.textContent = playerScore;
  computerScoreElement.textContent = computerScore;

  if (playerScore === 5 || computerScore === 5) {
    gameOver = true;
    moveButtons.forEach((button) => {
      button.disabled = true;
    });

    const playerWon = playerScore === 5;
    resultElement.textContent = playerWon ? "You won the game! 🎉" : "Computer won the game!";
    resultElement.dataset.result = playerWon ? "win" : "lose";
    gameHintElement.textContent = "Start a new game whenever you're ready.";
  }
}

function resetGame() {
  playerScore = 0;
  computerScore = 0;
  gameOver = false;
  waitingForRelease = false;
  releaseSince = 0;
  playerScoreElement.textContent = "0";
  computerScoreElement.textContent = "0";
  playerChoiceElement.textContent = "?";
  computerChoiceElement.textContent = "?";
  resultElement.textContent = "Choose your move to start!";
  delete resultElement.dataset.result;
  gameHintElement.textContent = "Pick a move and see what the computer chooses.";
  moveButtons.forEach((button) => {
    button.disabled = false;
  });
  if (cameraStream) {
    setCameraStatus("Camera ready. Hold rock, paper, or scissors steadily to play.");
  }
}

function distanceBetween(first, second) {
  return Math.hypot(first.x - second.x, first.y - second.y);
}

function recognizeGesture(landmarks) {
  const fingerIsExtended = (tipIndex, pipIndex) =>
    landmarks[tipIndex].y < landmarks[pipIndex].y;

  const index = fingerIsExtended(8, 6);
  const middle = fingerIsExtended(12, 10);
  const ring = fingerIsExtended(16, 14);
  const pinky = fingerIsExtended(20, 18);
  const extendedCount = [index, middle, ring, pinky].filter(Boolean).length;

  if (extendedCount === 0) return "rock";
  if (extendedCount === 4) return "paper";
  if (index && middle && !ring && !pinky) return "scissors";
  return null;
}

function processCameraFrame() {
  if (!cameraVideo.paused && cameraVideo.currentTime !== lastVideoTime) {
    const now = performance.now();
    if (now - lastDetectionTime >= 100) {
      lastDetectionTime = now;
      lastVideoTime = cameraVideo.currentTime;
      const result = handLandmarker.detectForVideo(cameraVideo, now);
      const landmarks = result.landmarks[0];
      const gesture = landmarks ? recognizeGesture(landmarks) : null;

      if (!gesture) {
        stableGesture = null;
        stableSince = 0;
        if (waitingForRelease) {
          if (!releaseSince) releaseSince = now;
          if (now - releaseSince >= gestureReleaseDuration) {
            waitingForRelease = false;
            releaseSince = 0;
            setCameraStatus("Camera ready. Hold rock, paper, or scissors steadily to play.");
          }
        } else if (!gameOver) {
          setCameraStatus(landmarks
            ? "Gesture not recognized. Try rock, paper, or scissors."
            : "Show one hand to the camera.");
        }
      } else {
        releaseSince = 0;
        if (!waitingForRelease && !gameOver) {
          if (gesture !== stableGesture) {
            stableGesture = gesture;
            stableSince = now;
            setCameraStatus(`Recognizing ${gesture}... hold it steady.`);
          } else if (now - stableSince >= gestureHoldDuration) {
            playRound(gesture);
            waitingForRelease = true;
            const gameMessage = gameOver
              ? "Game over. Start a new game to keep playing."
              : `${gesture[0].toUpperCase()}${gesture.slice(1)} detected! Relax your hand before the next move.`;
            setCameraStatus(gameMessage);
          }
        }
      }
    }
  }

  detectionFrame = requestAnimationFrame(processCameraFrame);
}

function cameraErrorMessage(error) {
  if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
    return "Camera permission was denied. Allow camera access in your browser, then try again.";
  }
  if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
    return "No camera was found on this device.";
  }
  if (error.name === "NotReadableError" || error.name === "TrackStartError") {
    return "The camera could not start. It may already be in use by another app.";
  }
  if (error.name === "SecurityError") {
    return "Camera access requires HTTPS or localhost. Open this page from a local web server.";
  }
  return `Could not start camera: ${error.message || "unknown error"}`;
}

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setCameraStatus("Camera access requires HTTPS or localhost. Open this page from a local web server.", "error");
    return;
  }

  startCameraButton.disabled = true;
  setCameraStatus("Requesting camera access...");

  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user" },
    });
    cameraVideo.srcObject = cameraStream;
    await cameraVideo.play();
    cameraPlaceholder.hidden = true;

    setCameraStatus("Loading hand recognition...");
    const vision = await import(
      `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${visionVersion}`
    );
    const fileset = await vision.FilesetResolver.forVisionTasks(
      `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${visionVersion}/wasm`,
    );
    handLandmarker = await vision.HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      },
      runningMode: "VIDEO",
      numHands: 1,
    });

    startCameraButton.hidden = true;
    stopCameraButton.hidden = false;
    stableGesture = null;
    stableSince = 0;
    waitingForRelease = false;
    releaseSince = 0;
    setCameraStatus("Camera ready. Hold rock, paper, or scissors steadily to play.");
    detectionFrame = requestAnimationFrame(processCameraFrame);
  } catch (error) {
    stopCamera();
    setCameraStatus(cameraErrorMessage(error), "error");
  }
}

function stopCamera() {
  if (detectionFrame) {
    cancelAnimationFrame(detectionFrame);
    detectionFrame = null;
  }
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }
  if (handLandmarker) {
    handLandmarker.close();
    handLandmarker = null;
  }
  cameraVideo.srcObject = null;
  cameraPlaceholder.hidden = false;
  startCameraButton.disabled = false;
  startCameraButton.hidden = false;
  stopCameraButton.hidden = true;
  stableGesture = null;
  stableSince = 0;
  waitingForRelease = false;
  releaseSince = 0;
}

moveButtons.forEach((button) => {
  button.addEventListener("click", () => playRound(button.dataset.choice));
});

resetButton.addEventListener("click", resetGame);
startCameraButton.addEventListener("click", startCamera);
stopCameraButton.addEventListener("click", () => {
  stopCamera();
  setCameraStatus("Camera stopped. You can still play with the buttons above.");
});
