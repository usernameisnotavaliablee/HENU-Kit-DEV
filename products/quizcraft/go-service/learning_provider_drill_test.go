//go:build learningdrill

package quizcraft

// Real-provider drill: `go test -tags learningdrill -run TestLearningProviderDrill -v`
// with DRILL_API_KEY set. Builds a fully valid snapshot+document, calls the real
// OpenAI-compatible endpoint, then runs the same validator the worker uses.
// Not compiled into normal test runs (needs the tag), so it never runs in CI.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"henukit.dev/quizcraft/internal/contract"
)

func TestLearningProviderDrill(t *testing.T) {
	apiKey := os.Getenv("DRILL_API_KEY")
	baseURL := os.Getenv("DRILL_BASE_URL")
	modelName := os.Getenv("DRILL_MODEL")
	if apiKey == "" || baseURL == "" || modelName == "" {
		t.Skip("set DRILL_API_KEY, DRILL_BASE_URL, DRILL_MODEL")
	}
	q1, q2, q3, q4 := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	v1, v2, v3, v4 := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	doc := LearningContentDocument{
		SchemaVersion: 1,
		Tags:          []LearningContentTag{{ID: "math.limit", Kind: "knowledge", Name: "极限", Definition: "极限与等价无穷小"}},
		Questions: []LearningContentQuestion{
			{QuestionID: q1, QuestionVersionID: v1, TagIDs: []string{"math.limit"}},
			{QuestionID: q2, QuestionVersionID: v2, TagIDs: []string{"math.limit"}},
			{QuestionID: q3, QuestionVersionID: v3, TagIDs: []string{"math.limit"}},
			{QuestionID: q4, QuestionVersionID: v4, TagIDs: []string{"math.limit"}},
		},
	}
	raw, _ := json.Marshal(doc)
	sum := sha256.Sum256(raw)
	opts := []string{"0", "1", "不存在", "无穷"}
	snapshot := LearningEvidenceSnapshot{
		SchemaVersion: "learning-evidence-v2", BankID: uuid.New(), BankVersionID: uuid.New(),
		ContentVersionID: uuid.New(), ContentSHA256: hex.EncodeToString(sum[:]),
		PreferenceRevision: 1, Goal: "exam_review", Cutoff: time.Now().UTC(),
		Statistics: []contract.LearningReportStatistic{
			{TagId: "math.limit", TagKind: "knowledge", Label: "极限", AttemptCount: 6, UniqueQuestionCount: 4, FirstCorrectCount: 2, RepeatAttemptCount: 2, RepeatCorrectCount: 1, LatestCorrectCount: 3},
		},
		QuestionContexts: []LearningQuestionContext{
			{QuestionID: q1, QuestionVersionID: v1, Kind: "single", Options: opts},
			{QuestionID: q2, QuestionVersionID: v2, Kind: "single", Options: opts},
			{QuestionID: q3, QuestionVersionID: v3, Kind: "single", Options: opts},
			{QuestionID: q4, QuestionVersionID: v4, Kind: "single", Options: opts},
		},
		Evidence: []contract.LearningReportEvidence{
			{EvidenceId: "ev-1", QuestionId: q1, QuestionVersionId: v1, Question: "求 lim(x→0) sin x / x", SubmittedAnswer: "0", ExpectedAnswer: "1", Correct: false, SubmittedAt: time.Now().Add(-48 * time.Hour).UTC()},
			{EvidenceId: "ev-2", QuestionId: q2, QuestionVersionId: v2, Question: "求 lim(x→0) (1-cos x) / x^2", SubmittedAnswer: "0", ExpectedAnswer: "1", Correct: false, SubmittedAt: time.Now().Add(-47 * time.Hour).UTC()},
			{EvidenceId: "ev-3", QuestionId: q3, QuestionVersionId: v3, Question: "求 lim(x→∞) (1+1/x)^x", SubmittedAnswer: "1", ExpectedAnswer: "1", Correct: true, SubmittedAt: time.Now().Add(-46 * time.Hour).UTC()},
			{EvidenceId: "ev-4", QuestionId: q4, QuestionVersionId: v4, Question: "求 lim(x→0) tan x / x", SubmittedAnswer: "不存在", ExpectedAnswer: "1", Correct: false, SubmittedAt: time.Now().Add(-45 * time.Hour).UTC()},
		},
		PracticeCandidates: map[string][]uuid.UUID{"math.limit": {q1, q2, q4}},
	}
	input, err := BuildLearningModelInput(snapshot, doc)
	if err != nil {
		t.Fatalf("build input: %v", err)
	}
	payload, _ := json.Marshal(input)
	t.Logf("bounded input bytes=%d evidence=%d", len(payload), len(input.Evidence))

	model, err := NewOpenAICompatibleLearningModel(LearningProviderConfig{BaseURL: baseURL, APIKey: apiKey, Model: modelName})
	if err != nil {
		t.Fatalf("provider config: %v", err)
	}
	versions := LearningJobVersions{Model: modelName, Prompt: LearningPromptVersion, Policy: LearningAnalysisPolicyVersion}
	out, err := model(context.Background(), input, versions)
	if err != nil {
		t.Fatalf("provider call: %v", err)
	}
	t.Logf("provider raw bytes=%d\n%s", len(out), out)
	decision, err := ValidateLearningModelDecision(out, snapshot, doc)
	if err != nil {
		t.Fatalf("validation failed for real provider output: %v\nraw: %s", err, out)
	}
	fmt.Fprintf(os.Stderr, "VALIDATED primary=%s findings=%d\n", decision.PrimaryTagID, len(decision.Findings))
	for _, f := range decision.Findings {
		fmt.Fprintf(os.Stderr, "  %s %s ev=%v reason=%q\n", f.TagID, f.Status, f.EvidenceIDs, f.PossibleReason)
	}
}
