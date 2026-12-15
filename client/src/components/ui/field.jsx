
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@ui-sdk/react/field'
import { labelClassName } from '@/components/ui/label'
import { cn } from '@/lib/utils'

// A ui-sdk Field: the label names the control inside (inputs, selects, comboboxes, switches,
// checkboxes) and the description and error describe it, with no ids to wire up.
export function FormItem({
  className,
  ...props
}) {
  return <Field className={cn('space-y-2.5', className)} {...props} />
}

// A group of controls that each have their own label, like a list of checkboxes: the legend
// names the group, so it doesn't take over the controls' names the way a FormItem would.
export function FormFieldSet({
  className,
  ...props
}) {
  return <FieldSet className={cn('space-y-2.5', className)} {...props} />
}

export function FormLegend({
  className,
  ...props
}) {
  return <FieldLegend className={cn(labelClassName, className)} {...props} />
}

export function FormLabel({
  className,
  required,
  children,
  ...props
}) {
  return (
    <FieldLabel className={cn(labelClassName, className)} {...props}>
      {children}
      {required && (
        <span className="text-destructive -ml-1.5" aria-hidden="true">
          *
        </span>
      )}
    </FieldLabel>
  )
}

export function FormDescription({
  className,
  ...props
}) {
  return (
    <FieldDescription
      className={cn('text-xs text-muted-foreground', className)}
      {...props}
    />
  )
}

export function humanizeError(rawMessage, fieldLabel) {
  const label = fieldLabel ?? 'This field'
  const message = String(rawMessage ?? '').trim()

  if (message.startsWith('[') || message.startsWith('{')) {
    try {
      const parsed = JSON.parse(message)
      const issues = Array.isArray(parsed) ? parsed : [parsed]
      const first = issues[0]

      if (first?.format === 'date' || /date/i.test(first?.path?.at(-1) ?? '')) {
        return `${label} must be a valid date.`
      }
      if (typeof first?.message === 'string') {
        return humanizeError(first.message, label)
      }
    } catch {
      // not JSON, so fall through to the existing string-based heuristics
    }
  }
  if (!message) return `Check the ${label.toLowerCase()}.`

  let match = message.match(/Too small: expected string to have >=(\d+)/i)
  if (match) {
    return `${label} must be at least ${match[1]} character${match[1] === '1' ? '' : 's'}.`
  }

  match = message.match(/Too big: expected string to have <=(\d+)/i)
  if (match) {
    return `${label} must be at most ${match[1]} character${match[1] === '1' ? '' : 's'}.`
  }

  match = message.match(/Too small: expected number to be >=(\d+)/i)
  if (match) return `${label} must be at least ${match[1]}.`

  match = message.match(/Too big: expected number to be <=(\d+)/i)
  if (match) return `${label} must be at most ${match[1]}.`

  if (/invalid_type|expected string, received/i.test(message)) {
    return `${label} is required.`
  }

  if (/invalid email/i.test(message)) {
    return 'Enter a valid email address.'
  }

  if (/invalid.*url/i.test(message)) {
    return 'Enter a valid URL.'
  }

  match = message.match(
    /duplicate key value violates unique constraint "([^"]+)"/i,
  )
  if (match) {
    const constraintName = match[1]
    const columnGuess = constraintName
      .replace(/^.*?_/, '')
      .replace(/_unique$|_key$|_idx$/, '')
      .replace(/_/g, ' ')

    if (columnGuess && columnGuess !== constraintName) {
      return `This ${columnGuess} is taken. Try a different one.`
    }
    return 'This is already in use. Try a different one.'
  }

  if (/foreign key constraint/i.test(message)) {
    return 'This action can\u2019t be completed because related data still references it.'
  }

  if (
    /failed query/i.test(message) ||
    /^insert into|^update |^select /i.test(message)
  ) {
    return 'Could not save. Try again in a minute.'
  }

  return (
    message.replace(/^Invalid input:\s*/i, '') ||
    `Check the ${label.toLowerCase()}.`
  )
}

export function FormMessage({
  errors,
  className,
  label
}) {
  const first = errors.find(Boolean)
  if (!first) return null
  return (
    <FieldError match className={cn('text-xs text-destructive', className)}>
      {humanizeError(first, label)}
    </FieldError>
  )
}
