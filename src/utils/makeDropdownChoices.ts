import { DropdownChoice } from '@companion-module/base'

const DEFAULT_OPTIONS = {
	labelOffset: 0,
}

interface MakeDropdownChoicesOptions {
	/** The offset to add to the label */
	labelOffset?: number
}

/**
 * Helper function for making a set of choices to use in a Companion action dropdown
 * @param labelPrefix The string to prefix each label with, e.g. 'Channel, 'DCA' etc
 * @param labelCount The number of labels to create
 * @param options Options as defined in MakeDropdownChoicesOptions
 * @returns An array of dropdown choices, e.g [{ id: 0, label: 'Channel 1' }, etc...]
 */
export const makeDropdownChoices = (
	labelPrefix: string,
	labelCount: number,
	options?: MakeDropdownChoicesOptions,
): DropdownChoice[] => {
	const { labelOffset } = { ...DEFAULT_OPTIONS, ...options }

	return Array.from({ length: labelCount }, (_, id) => ({ label: `${labelPrefix} ${id + 1 + labelOffset}`, id }))
}
