package audio

func openDevice(id string) (stream, error) {
	return openExclusiveDevice(id)
}
