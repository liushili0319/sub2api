package conversationlog

import (
	"context"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestDeleteExpired(t *testing.T) {
	for _, tc := range []struct {
		name string
		full int
		last int64
		err  error
		want int64
	}{
		{"idle", 0, 0, nil, 0},
		{"short batch", 1, 7, nil, 32},
		{"canceled second batch", 1, 0, context.Canceled, 25},
		{"tick cap", 40, 0, nil, 1000},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db, mock, err := sqlmock.New()
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = db.Close() })
			cutoff := time.Now()
			expect := func() *sqlmock.ExpectedExec {
				return mock.ExpectExec(`DELETE FROM conversation_logs .*created_at < \$1 ORDER BY id LIMIT \$2`).WithArgs(cutoff, 25)
			}
			for i := 0; i < tc.full; i++ {
				expect().WillReturnResult(sqlmock.NewResult(0, 25))
			}
			if tc.err != nil {
				expect().WillReturnError(tc.err)
			} else if tc.want < 1000 {
				expect().WillReturnResult(sqlmock.NewResult(0, tc.last))
			}
			r := Recorder{db: db}
			got, err := r.deleteExpired(context.Background(), cutoff)
			if got != tc.want || err != tc.err {
				t.Fatalf("deleted %d, err %v, want %d, %v", got, err, tc.want, tc.err)
			}
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Fatal(err)
			}
		})
	}
}
