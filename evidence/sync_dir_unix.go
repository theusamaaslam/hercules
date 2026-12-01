//go:build unix

package evidence

import (
	"errors"
	"os"
)

// syncDir flushes a directory, so that the blob entry just renamed into it
// survives a crash. The blob file itself is synced before the rename.
func syncDir(path string) error {
	d, err := os.Open(path)
	if err != nil {
		return err
	}
	return errors.Join(d.Sync(), d.Close())
}
